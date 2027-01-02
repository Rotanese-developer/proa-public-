// Puts your theme on before anything is drawn, so a dark theme never flashes white.
// It is a plain script, not a module, because modules run too late. js/theme.js writes what it reads.
(function () {
  try {
    var t = JSON.parse(localStorage.getItem('proa-theme') || 'null');
    if (!t) return;
    var root = document.documentElement;
    if (t.id) root.dataset.theme = t.id;
    for (var k in t.vars || {}) if (/^--[a-z-]+$/.test(k) && /^#[0-9a-f]{6}$/.test(t.vars[k])) root.style.setProperty(k, t.vars[k]);
    if (t.mode === 'dark' || t.mode === 'light') root.style.colorScheme = t.mode;
  } catch (e) { /* no storage: Proa simply follows the device */ }
})();
