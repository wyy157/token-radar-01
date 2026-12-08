(function () {
  var R = window.RADAR, rows = R.rows;
  var $ = function (id) { return document.getElementById(id); };
  var st = { q: '', cat: '', chain: '', wl: false, key: 'rank', dir: 1, sel: null };
  var cols = [
    ['rank', 'Rank', 'n'], ['name', 'Protocol', ''], ['category', 'Category', ''],
    ['tvl_usd', 'TVL', 'n'], ['change_7d', '7d', 'n'], ['age_days', 'Age (d)', 'n'],
    ['implied_value_usd', 'Implied value', 'n']
  ];
  function money(n) {
    if (n == null) return 'n/a';
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
    return '$' + n;
  }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function fill(sel, label, vals) {
    sel.textContent = '';
    var o = el('option', '', label); o.value = ''; sel.appendChild(o);
    vals.forEach(function (v) { var x = el('option', '', v); x.value = v; sel.appendChild(x); });
  }
  var cats = {}, chains = {};
  rows.forEach(function (r) {
    cats[r.category || 'Uncategorised'] = 1;
    (r.chains || []).forEach(function (c) { chains[c] = 1; });
  });
  fill($('cat'), 'All categories', Object.keys(cats).sort());
  fill($('chain'), 'All chains', Object.keys(chains).sort());
  $('sub').textContent = 'Pre-token protocols ranked by implied value. Snapshot as of ' + R.asOf + '.';
  var wlc = rows.filter(function (r) { return r.watchlist; }).length;
  var top = rows[0];
  $('stats').innerHTML = '';
  [[rows.length, 'on board'], [wlc, 'above floor'], [money(top.implied_value_usd), 'top: ' + top.name]].forEach(function (s) {
    var d = el('div', 'stat'); d.appendChild(el('b', '', String(s[0]))); d.appendChild(el('span', '', s[1]));
    $('stats').appendChild(d);
  });
  function head() {
    var h = $('head'); h.textContent = '';
    cols.forEach(function (c) {
      var th = el('th', c[2] + (st.key === c[0] ? ' on' : ''));
      var b = el('button', '', c[1] + (st.key === c[0] ? (st.dir > 0 ? ' \u25B2' : ' \u25BC') : ''));
      b.type = 'button';
      b.onclick = function () {
        if (st.key === c[0]) st.dir = -st.dir; else { st.key = c[0]; st.dir = (c[0] === 'name' || c[0] === 'category' || c[0] === 'rank') ? 1 : -1; }
        draw();
      };
      th.appendChild(b); h.appendChild(th);
    });
  }
  function view() {
    var q = st.q.toLowerCase();
    var out = rows.filter(function (r) {
      if (st.cat && (r.category || 'Uncategorised') !== st.cat) return false;
      if (st.chain && (r.chains || []).indexOf(st.chain) < 0) return false;
      if (st.wl && !r.watchlist) return false;
      if (q) {
        var hay = (r.name + ' ' + r.slug + ' ' + (r.category || '') + ' ' + (r.chains || []).join(' ')).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
    var k = st.key;
    out.sort(function (a, b) {
      var x = a[k], y = b[k];
      if (x == null && y == null) return a.rank - b.rank;
      if (x == null) return 1;
      if (y == null) return -1;
      var c = typeof x === 'string' ? x.localeCompare(y) : x - y;
      return c * st.dir || a.rank - b.rank;
    });
    return out;
  }
  function draw() {
    head();
    var v = view(), b = $('body'); b.textContent = '';
    v.forEach(function (r) {
      var tr = el('tr', r.slug === st.sel ? 'sel' : '');
      tr.tabIndex = 0;
      var n = el('td', 'n', String(r.rank));
      var nm = el('td', '', r.name);
      if (r.watchlist) nm.appendChild(el('span', 'tag', 'watchlist'));
      var ch = r.change_7d;
      var c7 = el('td', 'n ' + (ch > 0 ? 'up' : ch < 0 ? 'down' : ''), ch == null ? 'n/a' : (ch > 0 ? '+' : '') + ch.toFixed(1) + '%');
      [n, nm, el('td', '', r.category || 'Uncategorised'), el('td', 'n', money(r.tvl_usd)), c7,
        el('td', 'n', String(r.age_days)), el('td', 'n', money(r.implied_value_usd))].forEach(function (t) { tr.appendChild(t); });
      var go = function () { st.sel = r.slug; location.hash = r.slug; draw(); };
      tr.onclick = go;
      tr.onkeydown = function (e) { if (e.key === 'Enter') go(); };
      b.appendChild(tr);
    });
    $('count').textContent = v.length + ' of ' + rows.length + ' shown';
    detail();
  }
  function detail() {
    var d = $('detail'); d.textContent = '';
    var r = rows.filter(function (x) { return x.slug === st.sel; })[0];
    if (!r) { d.appendChild(el('p', 'empty', 'Select a protocol to see its implied value breakdown and farm plan.')); return; }
    d.appendChild(el('h2', '', '#' + r.rank + ' ' + r.name));
    d.appendChild(el('p', 'note', r.name + ' records no token in the snapshot. ' + (r.category || 'Uncategorised') + ' on ' + ((r.chains || []).slice(0, 5).join(', ') || 'unknown chains') + '.'));
    var kv = el('div', 'kv');
    [['Implied value', money(r.implied_value_usd)], ['TVL', money(r.tvl_usd)], ['Multiple', r.multiple + 'x'],
      ['Score', r.score.toFixed(3)], ['Age without token', r.age_days + ' days'], ['Listed', r.listed_at || 'n/a']].forEach(function (p) {
      var c = el('div'); c.appendChild(el('span', '', p[0])); c.appendChild(document.createTextNode(p[1])); kv.appendChild(c);
    });
    d.appendChild(kv);
    d.appendChild(el('h3', '', 'Farm steps'));
    var ol = el('ol');
    r.farm_steps.forEach(function (s) { ol.appendChild(el('li', '', s)); });
    d.appendChild(ol);
  }
  $('q').oninput = function (e) { st.q = e.target.value; draw(); };
  $('cat').onchange = function (e) { st.cat = e.target.value; draw(); };
  $('chain').onchange = function (e) { st.chain = e.target.value; draw(); };
  $('wl').onchange = function (e) { st.wl = e.target.checked; draw(); };
  if (location.hash.length > 1) st.sel = decodeURIComponent(location.hash.slice(1));
  draw();
})();
