// Small stand-alone runtime so the WIMS mockups open in any browser.
// Reference only: do not reuse this file in the app.
class DCLogic {
  constructor(p) { this.props = p || {}; this.state = {}; }
  setState(u) { this.state = { ...this.state, ...(typeof u === 'function' ? u(this.state) : u) }; draw(); }
}
let tpl, app, host;
const get = (scope, path) => path === 'true' ? true : path === 'false' ? false : path.split('.').reduce((v, k) => (v == null ? undefined : v[k]), scope);
const HOLE = /\{\{\s*([^}]+?)\s*\}\}/g;
const fill = (s, scope) => s.replace(HOLE, (_, p) => { const v = get(scope, p); return v == null ? '' : v; });
function copy(node, scope, out) {
  if (node.nodeType === 3) { out.appendChild(document.createTextNode(fill(node.data, scope))); return; }
  if (node.nodeType !== 1) return;
  const tag = node.localName;
  const kids = (sc, o) => node.childNodes.forEach((c) => copy(c, sc, o));
  if (tag === 'helmet') return;
  if (tag === 'sc-if') { if (get(scope, node.getAttribute('value').replace(/[{}]/g, '').trim())) kids(scope, out); return; }
  if (tag === 'sc-for') {
    const list = get(scope, node.getAttribute('list').replace(/[{}]/g, '').trim()) || [];
    list.forEach((x, i) => kids({ ...scope, [node.getAttribute('as')]: x, $index: i }, out)); return;
  }
  const el = node.cloneNode(false);
  for (const a of [...node.attributes]) {
    const whole = /^\{\{\s*([^}]+?)\s*\}\}$/.exec(a.value);
    if (/^on/.test(a.name) && whole) {
      el.removeAttribute(a.name);
      const fn = get(scope, whole[1]);
      const ev = a.name === 'onchange' && tag === 'input' && node.getAttribute('type') !== 'checkbox' ? 'input' : a.name.slice(2);
      if (typeof fn === 'function') el.addEventListener(ev, fn);
    } else if (a.name === 'checked' && whole) { const v = !!get(scope, whole[1]); el.removeAttribute('checked'); if (v) el.setAttribute('checked', ''); el.checked = v; }
    else if (HOLE.test(a.value)) { HOLE.lastIndex = 0; el.setAttribute(a.name, fill(a.value, scope)); }
    HOLE.lastIndex = 0;
  }
  kids(scope, el); out.appendChild(el);
}
function draw() {
  const f = document.activeElement, idx = f && f.matches('input') ? [...host.querySelectorAll('input')].indexOf(f) : -1, at = idx >= 0 && f.type !== 'checkbox' ? f.selectionStart : null;
  const scroll = [...host.querySelectorAll('div')].map((d) => d.scrollTop);
  const out = document.createDocumentFragment();
  tpl.childNodes.forEach((n) => copy(n, app.renderVals(), out));
  host.replaceChildren(out);
  [...host.querySelectorAll('div')].forEach((d, i) => { if (scroll[i]) d.scrollTop = scroll[i]; });
  if (idx >= 0) { const n = host.querySelectorAll('input')[idx]; if (n) { n.focus(); if (at != null && n.setSelectionRange) try { n.setSelectionRange(at, at); } catch (e) {} } }
}
document.write('<style>x-dc{display:none}</style>');
document.addEventListener('DOMContentLoaded', () => {
  tpl = document.querySelector('x-dc');
  document.querySelectorAll('helmet > *').forEach((n) => document.head.appendChild(n));
  host = document.createElement('div'); tpl.after(host); tpl.remove();
  const C = new Function('DCLogic', document.querySelector('[data-dc-script]').textContent + '\nreturn Component;')(DCLogic);
  app = new C({}); draw();
});
