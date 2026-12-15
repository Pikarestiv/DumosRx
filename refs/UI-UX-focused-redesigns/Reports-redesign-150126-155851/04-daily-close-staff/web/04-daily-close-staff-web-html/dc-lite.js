/* dc-lite: a tiny standalone renderer for the design files in this folder.
   It understands {{holes}}, <sc-if>, <sc-for>, <dc-import> and event handlers
   (onClick, onInput, onChange) the same way the design canvas does, so the
   exported pages stay clickable without the canvas. Reference only, not production code. */
(function () {
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var VOID = /<(input|br|img|meta|link|hr|col|source|area|wbr)(\s[^<>]*?)?\s*\/?>/g;
  var registry = {}, roots = [], pending = false;

  window.DCLogic = function DCLogic(props) { this.props = props || {}; this.state = {}; };
  window.DCLogic.prototype.setState = function (u) {
    var o = typeof u === 'function' ? u(this.state, this.props) : u;
    this.state = Object.assign({}, this.state, o || {});
    schedule();
  };
  window.DCLogic.prototype.forceUpdate = function () { schedule(); };

  function schedule() { if (!pending) { pending = true; Promise.resolve().then(function () { pending = false; roots.forEach(draw); }); } }

  function lookup(scope, raw) {
    var p = raw.trim();
    if (p === 'true') return true; if (p === 'false') return false; if (p === 'null') return null;
    if (/^-?\d+(\.\d+)?$/.test(p)) return Number(p);
    if (/^'.*'$|^".*"$/.test(p)) return p.slice(1, -1);
    var parts = p.split('.'), v = scope;
    for (var i = 0; i < parts.length; i++) { if (v == null) return undefined; v = v[parts[i]]; }
    return v;
  }
  var HOLE = /\{\{\s*([^}]+?)\s*\}\}/g, WHOLE = /^\s*\{\{\s*([^}]+?)\s*\}\}\s*$/;
  function interp(str, scope) { return str.replace(HOLE, function (_, p) { var v = lookup(scope, p); return v == null ? '' : String(v); }); }
  function attrVal(str, scope) { var m = str.match(WHOLE); return m ? lookup(scope, m[1]) : interp(str, scope); }
  function camel(s) { return s.replace(/-([a-z])/g, function (_, c) { return c.toUpperCase(); }); }

  function register(name, templateHTML, scriptText, helmetHTML) {
    var xml = new DOMParser().parseFromString('<root xmlns="http://www.w3.org/1999/xhtml">' + templateHTML.replace(VOID, function (m, t, a) { return '<' + t + (a || '') + '/>'; }) + '</root>', 'application/xhtml+xml');
    var err = xml.getElementsByTagName('parsererror')[0];
    if (err) throw new Error('Template ' + name + ' did not parse: ' + err.textContent.slice(0, 300));
    var Logic = new Function('DCLogic', scriptText + '\nreturn Component;')(window.DCLogic);
    registry[name] = { nodes: Array.prototype.slice.call(xml.documentElement.childNodes), Logic: Logic };
    if (helmetHTML) { var d = document.createElement('div'); d.innerHTML = helmetHTML; Array.prototype.slice.call(d.children).forEach(function (el) { if (el.tagName === 'LINK' || el.tagName === 'STYLE') document.head.appendChild(el); }); }
  }

  function instance(ctx, key, name, props) {
    var inst = ctx.instances[key];
    if (!inst) {
      inst = new registry[name].Logic(props);
      if (!inst.state) inst.state = {};
      if (ctx.init && key === 'root') Object.assign(inst.state, ctx.init);
      ctx.instances[key] = inst;
      if (inst.componentDidMount) Promise.resolve().then(function () { inst.componentDidMount(); });
    }
    inst.props = props;
    return inst;
  }

  function renderComponent(ctx, key, name, props) {
    var inst = instance(ctx, key, name, props);
    var vals = inst.renderVals ? inst.renderVals() : {};
    var out = [];
    registry[name].nodes.forEach(function (n) { renderNode(n, vals, ctx, key, out, false); });
    return out;
  }

  function renderNode(n, scope, ctx, key, out, inSvg) {
    if (n.nodeType === 3) { var t = interp(n.nodeValue, scope); if (t) out.push(document.createTextNode(t)); return; }
    if (n.nodeType !== 1) return;
    var tag = n.localName;
    var kids = Array.prototype.slice.call(n.childNodes);
    if (tag === 'sc-if') { if (attrVal(n.getAttribute('value') || '', scope)) kids.forEach(function (c) { renderNode(c, scope, ctx, key, out, inSvg); }); return; }
    if (tag === 'sc-for') {
      var list = attrVal(n.getAttribute('list') || '', scope) || [], as = n.getAttribute('as') || 'item';
      list.forEach(function (item, i) { var s = Object.create(scope); s[as] = item; s.$index = i; kids.forEach(function (c) { renderNode(c, s, ctx, key, out, inSvg); }); });
      return;
    }
    if (tag === 'dc-import') {
      var props = {}, name = n.getAttribute('name');
      Array.prototype.slice.call(n.attributes).forEach(function (a) { if (a.name !== 'name' && a.name.indexOf('hint-') !== 0) props[camel(a.name)] = attrVal(a.value, scope); });
      ctx.counter[key] = (ctx.counter[key] || 0) + 1;
      renderComponent(ctx, key + '/' + name + ctx.counter[key], name, props).forEach(function (x) { out.push(x); });
      return;
    }
    var svg = inSvg || tag === 'svg';
    var el = svg ? document.createElementNS(SVG_NS, tag) : document.createElement(tag);
    Array.prototype.slice.call(n.attributes).forEach(function (a) {
      var nm = a.name;
      if (nm === 'xmlns') return;
      var v = attrVal(a.value, scope);
      if (/^on[A-Z]/.test(nm)) { if (typeof v === 'function') el.addEventListener(nm.slice(2).toLowerCase(), v); return; }
      if (nm === 'value' && !svg) { el.value = v == null ? '' : v; if (tag !== 'textarea') el.setAttribute('value', v == null ? '' : v); return; }
      if (nm === 'checked' || nm === 'disabled') { el[nm] = !!v; if (v) el.setAttribute(nm, ''); return; }
      if (v === false || v == null) { if (/^aria-/.test(nm) && v === false) el.setAttribute(nm, 'false'); return; }
      if (v === true) { el.setAttribute(nm, /^aria-/.test(nm) ? 'true' : ''); return; }
      el.setAttribute(nm === 'className' ? 'class' : nm, String(v));
    });
    var inner = [];
    kids.forEach(function (c) { renderNode(c, scope, ctx, key, inner, svg); });
    inner.forEach(function (c) { el.appendChild(c); });
    if (tag === 'textarea') { var tv = attrVal(n.getAttribute('value') || '', scope); el.value = tv == null ? '' : tv; }
    out.push(el);
  }

  function pathOf(el, root) { var p = []; while (el && el !== root) { var par = el.parentNode; if (!par) return null; p.unshift(Array.prototype.indexOf.call(par.childNodes, el)); el = par; } return el === root ? p : null; }
  function atPath(root, p) { var el = root; for (var i = 0; el && i < p.length; i++) el = el.childNodes[p[i]]; return el; }

  function draw(r) {
    var focus = document.activeElement && r.el.contains(document.activeElement) ? pathOf(document.activeElement, r.el) : null;
    var sel = focus && document.activeElement.selectionStart != null ? [document.activeElement.selectionStart, document.activeElement.selectionEnd] : null;
    var scrolls = [];
    r.el.querySelectorAll('*').forEach(function (e) { if (e.scrollTop || e.scrollLeft) scrolls.push([pathOf(e, r.el), e.scrollTop, e.scrollLeft]); });
    r.ctx.counter = {};
    var nodes = renderComponent(r.ctx, 'root', r.name, r.props);
    r.el.replaceChildren.apply(r.el, nodes);
    scrolls.forEach(function (s) { var e = s[0] && atPath(r.el, s[0]); if (e) { e.scrollTop = s[1]; e.scrollLeft = s[2]; } });
    if (focus) { var f = atPath(r.el, focus); if (f && f.focus) { f.focus(); if (sel && f.setSelectionRange) try { f.setSelectionRange(sel[0], sel[1]); } catch (e) {} } }
  }

  window.dcLite = {
    register: register,
    mount: function (el, name, props, initState) { var r = { el: el, name: name, props: props || {}, ctx: { instances: {}, counter: {}, init: initState || null } }; roots.push(r); draw(r); },
    registerFromScripts: function () {
      document.querySelectorAll('script[type="text/x-dc-template"]').forEach(function (t) {
        var name = t.getAttribute('data-name');
        register(name, t.textContent, document.querySelector('script[type="text/x-dc-logic"][data-name="' + name + '"]').textContent, (document.querySelector('script[type="text/x-dc-helmet"][data-name="' + name + '"]') || {}).textContent || '');
      });
    }
  };
})();
