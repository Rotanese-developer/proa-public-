// Talking to AI providers with your own API key. This file comes from Mindloft (same owner).
// No screen code: request building, streaming (Server-Sent Events) and model lists.
//
// Nothing here runs until the user has added a key and pressed Send.

export const ANTHROPIC_VERSION = '2026-10-21';
export const ANTHROPIC_FALLBACK_BETA = 'server-side-fallback-2026-07-01';

export const PROVIDERS = {
  anthropic: {
    id: 'anthropic', name: 'Claude (Anthropic)', short: 'Claude', host: 'api.anthropic.com',
    keyHelp: 'Create a key in the Claude Console (API keys page). Billed per use.',
    keyPattern: /^sk-ant-/,
    defaultModel: 'claude-sonnet-5-6',
    models: [
      { id: 'claude-sonnet-5-6', label: 'Claude Sonnet 5.6', note: 'Balanced — the default' },
      { id: 'claude-opus-5-6', label: 'Claude Opus 5.6', note: 'Most capable, costs more' },
      { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', note: 'Fastest and cheapest' },
    ],
    cost: 'Paid per use.',
  },
  gemini: {
    id: 'gemini', name: 'Google Gemini', short: 'Gemini', host: 'generativelanguage.googleapis.com',
    keyHelp: 'Create a key in Google AI Studio. Google has offered a free tier with rate limits — check their current terms.',
    keyPattern: /^AIza/,
    defaultModel: '',
    models: [],
    cost: 'Free tier available (rate-limited); paid above it.',
  },
  openrouter: {
    id: 'openrouter', name: 'OpenRouter', short: 'OpenRouter', host: 'openrouter.ai',
    keyHelp: 'Create a key at openrouter.ai. Models ending in “:free” cost nothing but have daily limits. DeepSeek and many others are available here.',
    keyPattern: /^sk-or-/,
    defaultModel: '',
    models: [],
    cost: 'Free models available; others paid per use.',
  },
  deepseek: {
    id: 'deepseek', name: 'DeepSeek', short: 'DeepSeek', host: 'api.deepseek.com',
    keyHelp: 'Create a key on the DeepSeek platform. Low prices, paid per use. If your browser blocks direct calls, use DeepSeek through OpenRouter instead.',
    keyPattern: /^sk-/,
    defaultModel: 'deepseek-chat',
    models: [
      { id: 'deepseek-chat', label: 'DeepSeek Chat', note: 'General chat' },
      { id: 'deepseek-reasoner', label: 'DeepSeek Reasoner', note: 'Thinks before answering' },
    ],
    cost: 'Paid per use (low prices).',
  },
};

export class AIError extends Error {
  constructor(message, { status = 0, kind = 'error', provider = '' } = {}) {
    super(message);
    this.name = 'AIError';
    this.status = status;
    this.kind = kind;
    this.provider = provider;
  }
}

// ---------------------------------------------------------------------------
// Server-Sent Events: a line parser that copes with \n, \r\n and \r, and with
// chunks that split a line (or a \r\n pair) anywhere.

export function createSSEParser(onEvent) {
  let buf = '';
  let data = [];
  let evt = '';
  function line(l) {
    if (l === '') {
      if (data.length) onEvent({ event: evt || 'message', data: data.join('\n') });
      data = []; evt = '';
      return;
    }
    if (l[0] === ':') return; // comment / keep-alive
    const k = l.indexOf(':');
    const field = k < 0 ? l : l.slice(0, k);
    let val = k < 0 ? '' : l.slice(k + 1);
    if (val[0] === ' ') val = val.slice(1);
    if (field === 'data') data.push(val);
    else if (field === 'event') evt = val;
  }
  return {
    push(chunk) {
      buf += chunk;
      let start = 0;
      for (let i = 0; i < buf.length; i++) {
        const c = buf[i];
        if (c !== '\n' && c !== '\r') continue;
        if (c === '\r' && i === buf.length - 1) break; // maybe half of \r\n: wait for more
        line(buf.slice(start, i));
        if (c === '\r' && buf[i + 1] === '\n') i++;
        start = i + 1;
      }
      buf = buf.slice(start);
    },
    end() {
      if (buf) line(buf.replace(/\r$/, ''));
      buf = '';
      line('');
    },
  };
}

async function readSSE(res, onEvent, signal) {
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  const p = createSSEParser(onEvent);
  try {
    for (;;) {
      if (signal?.aborted) throw abortErr();
      const { value, done } = await reader.read();
      if (done) break;
      p.push(dec.decode(value, { stream: true }));
    }
    p.push(dec.decode());
    p.end();
  } finally {
    try { reader.releaseLock(); } catch { /* ignore */ }
  }
}

function abortErr() { const e = new Error('Stopped'); e.name = 'AbortError'; return e; }

// ---------------------------------------------------------------------------
// Conversation -> provider message lists.
// Stored chat messages: { role: 'user'|'assistant', content, sent?, blocks?,
//   provider?, sys?, excluded? }. `sent` is the exact text sent for a user turn
// (the typed text plus any note context); `blocks` are Claude's raw content
// blocks, replayed unchanged so its earlier reasoning stays valid.

function usable(msgs) {
  return msgs.filter(m => !m.excluded && (m.role === 'user' || m.role === 'assistant') &&
    ((m.role === 'user' && String(m.sent ?? m.content ?? '').trim()) || (m.role === 'assistant' && (String(m.content || '').trim() || (m.blocks && m.blocks.length)))));
}

function mergeSameRole(list, join) {
  const out = [];
  for (const m of list) {
    const last = out[out.length - 1];
    if (last && last.role === m.role) join(last, m);
    else out.push({ ...m });
  }
  return out;
}

const asBlocks = c => (Array.isArray(c) ? c : [{ type: 'text', text: String(c) }]);

export function toAnthropicMessages(msgs, sysHash) {
  const list = usable(msgs).map(m => {
    if (m.role === 'user') return { role: 'user', content: String(m.sent ?? m.content) };
    const replay = m.provider === 'anthropic' && Array.isArray(m.blocks) && m.blocks.length && m.sys === sysHash;
    return { role: 'assistant', content: replay ? m.blocks : String(m.content) };
  });
  const merged = mergeSameRole(list, (a, b) => {
    if (typeof a.content === 'string' && typeof b.content === 'string') a.content = a.content + '\n\n' + b.content;
    else a.content = [...asBlocks(a.content), ...asBlocks(b.content)];
  });
  while (merged.length && merged[0].role !== 'user') merged.shift();
  return merged;
}

export function toGeminiContents(msgs) {
  const list = usable(msgs).map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: String(m.role === 'user' ? (m.sent ?? m.content) : m.content) }] }));
  const merged = mergeSameRole(list, (a, b) => { a.parts = [{ text: a.parts[0].text + '\n\n' + b.parts[0].text }]; });
  while (merged.length && merged[0].role !== 'user') merged.shift();
  return merged;
}

export function toOpenAIMessages(msgs, system) {
  const list = usable(msgs).map(m => ({ role: m.role, content: String(m.role === 'user' ? (m.sent ?? m.content) : m.content) }));
  const merged = mergeSameRole(list, (a, b) => { a.content += '\n\n' + b.content; });
  while (merged.length && merged[0].role !== 'user') merged.shift();
  return system ? [{ role: 'system', content: system }, ...merged] : merged;
}

// ---------------------------------------------------------------------------
// Requests

/** Server-side fallback is offered for Sonnet and Opus; Haiku 5.5 has none. */
export function anthropicSupportsFallback(model) {
  return /^claude-(sonnet|opus)-/.test(model || '');
}

export function buildAnthropicRequest({ key, model, system, messages, effort = 'low', maxTokens = 8000 }) {
  const fallback = anthropicSupportsFallback(model);
  const headers = {
    'content-type': 'application/json',
    'x-api-key': key,
    'anthropic-version': ANTHROPIC_VERSION,
    // Required by Anthropic for calls made straight from a browser. The key
    // belongs to the user and stays on their device.
    'anthropic-dangerous-direct-browser-access': 'true',
  };
  if (fallback) headers['anthropic-beta'] = ANTHROPIC_FALLBACK_BETA;
  const body = { model, max_tokens: maxTokens, stream: true, messages };
  if (system) body.system = system;
  if (effort) body.output_config = { effort };
  if (fallback) body.fallbacks = 'default';
  return { url: 'https://api.anthropic.com/v1/messages', init: { method: 'POST', headers, body: JSON.stringify(body) } };
}

export function buildGeminiRequest({ key, model, system, contents }) {
  const body = { contents };
  if (system) body.systemInstruction = { parts: [{ text: system }] };
  return {
    url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`,
    init: { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body) },
  };
}

export function buildOpenAIRequest(provider, { key, model, messages }) {
  const url = provider === 'openrouter' ? 'https://openrouter.ai/api/v1/chat/completions' : 'https://api.deepseek.com/chat/completions';
  return {
    url,
    init: { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify({ model, messages, stream: true }) },
  };
}

// ---------------------------------------------------------------------------
// Errors

export async function httpError(provider, res) {
  let text = '';
  try { text = await res.text(); } catch { /* ignore */ }
  let detail = '';
  try {
    const j = JSON.parse(text);
    const e = Array.isArray(j) ? j[0]?.error : j.error;
    detail = (e && (e.message || e.status)) || j.message || '';
  } catch { detail = text.slice(0, 200); }
  const name = PROVIDERS[provider]?.short || provider;
  const s = res.status;
  let msg;
  let kind = 'error';
  if (s === 401 || s === 403) { msg = `${name} rejected the API key. Check it in Settings → AI.`; kind = 'auth'; }
  else if (s === 404) { msg = `${name} doesn't know that model. Pick another one in Settings → AI.`; kind = 'model'; }
  else if (s === 429) { msg = `${name} says you've hit a rate or usage limit. Wait a bit, or check your plan.`; kind = 'rate'; }
  else if (s === 402) { msg = `${name} says your account has no credit left.`; kind = 'billing'; }
  else if (s === 529 || s === 503) { msg = `${name} is overloaded right now. Try again in a moment.`; kind = 'busy'; }
  else if (s >= 500) { msg = `${name} had a server error (${s}). Try again.`; kind = 'server'; }
  else msg = `${name} returned an error (${s}).`;
  if (detail && !msg.includes(detail)) msg += ` Details: ${detail}`;
  return new AIError(msg, { status: s, kind, provider });
}

export function networkError(provider, e) {
  if (e?.name === 'AbortError') return e;
  const name = PROVIDERS[provider]?.short || provider;
  let msg = `Couldn't reach ${name}. Check your internet connection.`;
  if (provider === 'deepseek') msg += ' DeepSeek may also refuse calls made straight from a browser; if this keeps happening, use DeepSeek through OpenRouter.';
  return new AIError(msg, { kind: 'network', provider });
}

// ---------------------------------------------------------------------------
// Streaming

/**
 * Send a conversation and stream the reply.
 * @returns {Promise<{text, blocks, model, stop, refusalCategory, usage, fallback}>}
 *   stop: 'end' | 'max_tokens' | 'refusal' | 'stopped' | 'safety' | other provider reason
 */
export async function streamChat({ provider, key, model, system, messages, sysHash, effort, signal, onText, fetchImpl }) {
  const f = fetchImpl || globalThis.fetch.bind(globalThis);
  if (!key) throw new AIError('Add an API key in Settings → AI first.', { kind: 'nokey', provider });
  if (!model) throw new AIError('Choose a model in Settings → AI first.', { kind: 'nomodel', provider });
  let req;
  if (provider === 'anthropic') req = buildAnthropicRequest({ key, model, system, messages: toAnthropicMessages(messages, sysHash), effort });
  else if (provider === 'gemini') req = buildGeminiRequest({ key, model, system, contents: toGeminiContents(messages) });
  else if (provider === 'openrouter' || provider === 'deepseek') req = buildOpenAIRequest(provider, { key, model, messages: toOpenAIMessages(messages, system) });
  else throw new AIError('Unknown AI provider.', { provider });

  let res;
  try { res = await f(req.url, { ...req.init, signal }); }
  catch (e) { throw networkError(provider, e); }
  if (!res.ok) throw await httpError(provider, res);
  if (!res.body) throw new AIError('The reply could not be read (no stream).', { provider });

  const out = { text: '', blocks: null, model, stop: 'end', refusalCategory: null, usage: { input: 0, output: 0 }, fallback: false };
  const emit = () => { try { onText?.(out.text); } catch (e) { console.error(e); } };
  let handler;
  if (provider === 'anthropic') handler = anthropicHandler(out, emit);
  else if (provider === 'gemini') handler = geminiHandler(out, emit);
  else handler = openAIHandler(out, emit, provider);
  try {
    await readSSE(res, handler, signal);
  } catch (e) {
    if (e?.name === 'AbortError' || signal?.aborted) { out.stop = 'stopped'; out.blocks = null; return out; }
    if (e instanceof AIError) throw e;
    throw networkError(provider, e);
  }
  return out;
}

function anthropicHandler(out, emit) {
  const blocks = [];
  let unknown = false;
  const refreshText = () => { out.text = blocks.filter(b => b && b.type === 'text').map(b => b.text).join(''); };
  return ({ data }) => {
    let d;
    try { d = JSON.parse(data); } catch { return; }
    switch (d.type) {
      case 'message_start':
        if (d.message?.model) out.model = d.message.model;
        if (d.message?.usage) out.usage.input = (d.message.usage.input_tokens || 0) + (d.message.usage.cache_read_input_tokens || 0) + (d.message.usage.cache_creation_input_tokens || 0);
        break;
      case 'content_block_start': {
        const cb = d.content_block || {};
        if (cb.type === 'text') blocks[d.index] = { type: 'text', text: cb.text || '' };
        else if (cb.type === 'thinking') blocks[d.index] = { type: 'thinking', thinking: cb.thinking || '', signature: cb.signature || '' };
        else if (cb.type === 'redacted_thinking') blocks[d.index] = { type: 'redacted_thinking', data: cb.data };
        else if (cb.type === 'fallback') { out.fallback = true; blocks[d.index] = { type: 'fallback', raw: cb }; }
        else { unknown = true; blocks[d.index] = { type: cb.type || 'unknown' }; }
        refreshText();
        break;
      }
      case 'content_block_delta': {
        const b = blocks[d.index];
        const dl = d.delta || {};
        if (!b) break;
        if (dl.type === 'text_delta' && b.type === 'text') { b.text += dl.text || ''; refreshText(); emit(); }
        else if (dl.type === 'thinking_delta' && b.type === 'thinking') b.thinking += dl.thinking || '';
        else if (dl.type === 'signature_delta' && b.type === 'thinking') b.signature = dl.signature || b.signature;
        break;
      }
      case 'message_delta':
        if (d.delta?.stop_reason) out.stop = d.delta.stop_reason === 'end_turn' ? 'end' : d.delta.stop_reason;
        if (d.delta?.stop_details?.category) out.refusalCategory = d.delta.stop_details.category;
        if (d.usage?.output_tokens != null) out.usage.output = d.usage.output_tokens;
        break;
      case 'message_stop': {
        // Keep Claude's blocks for replay only when they are complete and
        // simple (text + thinking). After a fallback, or with anything
        // unfamiliar, keep the text only — always a valid history.
        const clean = blocks.filter(Boolean);
        const ok = !out.fallback && !unknown && clean.every(b => b.type === 'text' || b.type === 'redacted_thinking' || (b.type === 'thinking' && b.signature));
        out.blocks = ok && clean.some(b => b.type !== 'text') ? clean : null;
        break;
      }
      case 'error':
        throw new AIError(`Claude stopped with an error: ${d.error?.message || 'unknown error'}`, { kind: d.error?.type === 'overloaded_error' ? 'busy' : 'error', provider: 'anthropic' });
      default: break;
    }
    if (out.stop === 'refusal') { out.text = ''; out.blocks = null; }
  };
}

function geminiHandler(out, emit) {
  return ({ data }) => {
    let d;
    try { d = JSON.parse(data); } catch { return; }
    if (d.error) throw new AIError(`Gemini stopped with an error: ${d.error.message || d.error.status || 'unknown'}`, { provider: 'gemini' });
    if (d.modelVersion) out.model = d.modelVersion;
    if (d.promptFeedback?.blockReason) { out.stop = 'refusal'; out.refusalCategory = d.promptFeedback.blockReason; out.text = ''; return; }
    const c = d.candidates?.[0];
    if (c?.content?.parts) {
      let add = '';
      for (const p of c.content.parts) if (typeof p.text === 'string' && !p.thought) add += p.text;
      if (add) { out.text += add; emit(); }
    }
    if (c?.finishReason) {
      const r = c.finishReason;
      out.stop = r === 'STOP' ? 'end' : r === 'MAX_TOKENS' ? 'max_tokens' : (r === 'SAFETY' || r === 'PROHIBITED_CONTENT' || r === 'BLOCKLIST' || r === 'SPII') ? 'refusal' : r.toLowerCase();
      if (out.stop === 'refusal') { out.refusalCategory = r; out.text = ''; }
    }
    if (d.usageMetadata) { out.usage.input = d.usageMetadata.promptTokenCount || 0; out.usage.output = (d.usageMetadata.candidatesTokenCount || 0) + (d.usageMetadata.thoughtsTokenCount || 0); }
  };
}

function openAIHandler(out, emit, provider) {
  return ({ data }) => {
    if (data === '[DONE]') return;
    let d;
    try { d = JSON.parse(data); } catch { return; }
    if (d.error) throw new AIError(`${PROVIDERS[provider].short} stopped with an error: ${d.error.message || 'unknown'}`, { provider });
    if (d.model) out.model = d.model;
    const c = d.choices?.[0];
    const t = c?.delta?.content;
    if (typeof t === 'string' && t) { out.text += t; emit(); }
    if (c?.finish_reason) {
      const r = c.finish_reason;
      out.stop = r === 'stop' ? 'end' : r === 'length' ? 'max_tokens' : r === 'content_filter' ? 'refusal' : r;
      if (out.stop === 'refusal') out.text = '';
    }
    if (d.usage) { out.usage.input = d.usage.prompt_tokens || 0; out.usage.output = d.usage.completion_tokens || 0; }
  };
}

// ---------------------------------------------------------------------------
// Model lists (so the user can pick whatever their provider offers today)

export async function listModels(provider, key, fetchImpl) {
  const f = fetchImpl || globalThis.fetch.bind(globalThis);
  let res;
  try {
    if (provider === 'anthropic') res = await f('https://api.anthropic.com/v1/models?limit=100', { headers: { 'x-api-key': key, 'anthropic-version': ANTHROPIC_VERSION, 'anthropic-dangerous-direct-browser-access': 'true' } });
    else if (provider === 'gemini') res = await f('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000', { headers: { 'x-goog-api-key': key } });
    else if (provider === 'openrouter') res = await f('https://openrouter.ai/api/v1/models');
    else if (provider === 'deepseek') res = await f('https://api.deepseek.com/models', { headers: { authorization: `Bearer ${key}` } });
    else return [];
  } catch (e) { throw networkError(provider, e); }
  if (!res.ok) throw await httpError(provider, res);
  const j = await res.json();
  if (provider === 'anthropic') return (j.data || []).map(m => ({ id: m.id, label: m.display_name || m.id }));
  if (provider === 'gemini') {
    return (j.models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map(m => ({ id: String(m.name || '').replace(/^models\//, ''), label: m.displayName || m.name }))
      .filter(m => m.id && !/embedding|aqa|imagen|veo|tts|image-generation/i.test(m.id));
  }
  if (provider === 'openrouter') {
    return (j.data || []).map(m => ({
      id: m.id, label: m.name || m.id,
      free: /:free$/.test(m.id) || (String(m.pricing?.prompt) === '0' && String(m.pricing?.completion) === '0'),
    })).sort((a, b) => (b.free - a.free) || a.label.localeCompare(b.label));
  }
  return (j.data || []).map(m => ({ id: m.id, label: m.id }));
}
