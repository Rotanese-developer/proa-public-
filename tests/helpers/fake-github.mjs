// A stand-in for GitHub's API that keeps a tiny repository in memory.
// Used by the browser tests, so they never touch the real GitHub.
import crypto from 'node:crypto';
const gitSha = (type, buf) => crypto.createHash('sha1').update(`${type} ${buf.length}\0`).update(buf).digest('hex');

export class FakeGitHub {
  constructor({ isPrivate = true, token = 'good' } = {}) { Object.assign(this, { blobs: new Map(), trees: new Map(), commits: new Map(), head: null, isPrivate, token, calls: [], failNext: 0 }); }
  get files() { return this.head ? this.trees.get(this.commits.get(this.head).tree) : new Map(); }
  read(p) { return this.blobs.get(this.files.get(p))?.toString(); }
  write(entries, message = 'outside change') { // a change made by something other than the app
    const t = new Map(this.files); for (const [p, c] of Object.entries(entries)) t.set(p, this.blob(c)); this.push(this.tree(t), message);
  }
  blob(c) { const b = Buffer.from(c), s = gitSha('blob', b); this.blobs.set(s, b); return s; }
  tree(m) { const s = gitSha('tree', Buffer.from(JSON.stringify([...m].sort()))); this.trees.set(s, m); return s; }
  push(tree, message) { const s = gitSha('commit', Buffer.from(JSON.stringify([tree, this.head, message, this.commits.size]))); this.commits.set(s, { tree, parent: this.head, message }); this.head = s; return s; }
  handle(method, path, headers, body) {
    this.calls.push(method + ' ' + path);
    const ok = (o, status = 200) => ({ status, body: o }), no = (status, message) => ({ status, body: { message } });
    if (headers.authorization !== 'Bearer ' + this.token) return no(401, 'Bad credentials');
    if (this.failNext > 0) { this.failNext--; return no(500, 'oops'); }
    const p = path.replace(/^\/repos\/[^/]+\/[^/]+/, '').split('?')[0], j = body ? JSON.parse(body) : null;
    let m;
    if (method === 'GET' && p === '') return ok({ full_name: 'me/proa-data', private: this.isPrivate, permissions: { push: true } });
    if (p.startsWith('/contents/') && method === 'PUT') { this.write({ [p.slice(10)]: Buffer.from(j.content, 'base64') }, j.message); return ok({}, 201); }
    if (!this.head) return no(409, 'Git Repository is empty.');
    if (method === 'GET' && p === '/git/ref/heads/main') return ok({ object: { sha: this.head } });
    if (method === 'GET' && (m = p.match(/^\/git\/commits\/(\w+)$/))) return ok({ tree: { sha: this.commits.get(m[1]).tree } });
    if (method === 'GET' && (m = p.match(/^\/git\/trees\/(\w+)$/))) return ok({ tree: [...this.trees.get(m[1])].map(([path, sha]) => ({ path, sha, type: 'blob' })) });
    if (method === 'GET' && (m = p.match(/^\/git\/blobs\/(\w+)$/))) return ok({ content: this.blobs.get(m[1]).toString('base64').replace(/(.{60})/g, '$1\n') });
    if (method === 'POST' && p === '/git/trees') { const t = new Map(this.trees.get(j.base_tree)); for (const e of j.tree) t.set(e.path, this.blob(e.content)); return ok({ sha: this.tree(t) }, 201); }
    if (method === 'POST' && p === '/git/commits') { const s = gitSha('commit', Buffer.from(JSON.stringify([j, this.commits.size]))); this.commits.set(s, { tree: j.tree, parent: j.parents[0], message: j.message }); return ok({ sha: s }, 201); }
    if (method === 'PATCH' && p === '/git/refs/heads/main') { this.beforePatch?.(); if (this.commits.get(j.sha).parent !== this.head) return no(422, 'Update is not a fast forward'); this.head = j.sha; return ok({}); }
    return no(404, 'Not Found');
  }
  async attach(context) {
    await context.route('https://api.github.com/**', async (route) => {
      const r = route.request(), cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
      if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const a = this.handle(r.method(), new URL(r.url()).pathname + new URL(r.url()).search, r.headers(), r.postData());
      return route.fulfill({ status: a.status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(a.body) });
    });
  }
}
