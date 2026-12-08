// Token Launch Radar dashboard: renders window.RADAR (written by main.ts)
// as a sortable, filterable board with a per-protocol detail panel.
// No network, no framework: plain DOM code over the data script.
(function () {
  var DATA = window.RADAR;
  var ROWS = DATA.rows;
  var byId = function (id) { return document.getElementById(id); };

  var filters = { text: '', category: '', chain: '', watchlistOnly: false, sortKey: 'rank', sortDir: 1, selected: null };

  var COLUMNS = [
    { key: 'rank', label: 'Rank', num: true },
    { key: 'name', label: 'Protocol', num: false },
    { key: 'category', label: 'Category', num: false },
    { key: 'tvl_usd', label: 'TVL', num: true },
    { key: 'change_7d', label: '7d', num: true },
    { key: 'age_days', label: 'Age (d)', num: true },
    { key: 'implied_value_usd', label: 'Implied value', num: true },
  ];

  function usd(n) {
    if (n == null) return 'n/a';
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
    return '$' + n;
  }
  function tag(name, cls, text) {
    var node = document.createElement(name);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }
  function fillSelect(select, placeholder, values) {
    select.textContent = '';
    var first = tag('option', '', placeholder);
    first.value = '';
    select.appendChild(first);
    values.forEach(function (v) {
      var opt = tag('option', '', v);
      opt.value = v;
      select.appendChild(opt);
    });
  }

  var categories = {};
  var chains = {};
  ROWS.forEach(function (r) {
    categories[r.category || 'Uncategorised'] = true;
    (r.chains || []).forEach(function (c) { chains[c] = true; });
  });
  fillSelect(byId('cat'), 'All categories', Object.keys(categories).sort());
  fillSelect(byId('chain'), 'All chains', Object.keys(chains).sort());

  byId('sub').textContent = 'Pre-token protocols ranked by implied value. Snapshot as of ' + DATA.asOf + '.';
  var onWatchlist = ROWS.filter(function (r) { return r.watchlist; }).length;
  var stats = byId('stats');
  stats.innerHTML = '';
  [
    [String(ROWS.length), 'on board'],
    [String(onWatchlist), 'above floor'],
    [usd(ROWS[0].implied_value_usd), 'top: ' + ROWS[0].name],
  ].forEach(function (pair) {
    var card = tag('div', 'stat');
    card.appendChild(tag('b', '', pair[0]));
    card.appendChild(tag('span', '', pair[1]));
    stats.appendChild(card);
  });

  function renderHead() {
    var headRow = byId('head');
    headRow.textContent = '';
    COLUMNS.forEach(function (col) {
      var th = tag('th', (col.num ? 'n' : '') + (filters.sortKey === col.key ? ' on' : ''));
      var btn = tag('button', '', col.label + (filters.sortKey === col.key ? (filters.sortDir > 0 ? ' \u25B2' : ' \u25BC') : ''));
      btn.type = 'button';
      btn.addEventListener('click', function () {
        if (filters.sortKey === col.key) {
          filters.sortDir = -filters.sortDir;
        } else {
          filters.sortKey = col.key;
          filters.sortDir = (col.key === 'name' || col.key === 'category' || col.key === 'rank') ? 1 : -1;
        }
        renderBoard();
      });
      th.appendChild(btn);
      headRow.appendChild(th);
    });
  }

  function filteredRows() {
    var needle = filters.text.toLowerCase();
    var list = ROWS.filter(function (r) {
      if (filters.category && (r.category || 'Uncategorised') !== filters.category) return false;
      if (filters.chain && (r.chains || []).indexOf(filters.chain) < 0) return false;
      if (filters.watchlistOnly && !r.watchlist) return false;
      if (needle) {
        var haystack = (r.name + ' ' + r.slug + ' ' + (r.category || '') + ' ' + (r.chains || []).join(' ')).toLowerCase();
        if (haystack.indexOf(needle) < 0) return false;
      }
      return true;
    });
    var key = filters.sortKey;
    list.sort(function (a, b) {
      var x = a[key];
      var y = b[key];
      if (x == null && y == null) return a.rank - b.rank;
      if (x == null) return 1;
      if (y == null) return -1;
      var cmp = typeof x === 'string' ? x.localeCompare(y) : x - y;
      return cmp * filters.sortDir || a.rank - b.rank;
    });
    return list;
  }

  function renderBoard() {
    renderHead();
    var visible = filteredRows();
    var tbody = byId('body');
    tbody.textContent = '';
    visible.forEach(function (r) {
      var tr = tag('tr', r.slug === filters.selected ? 'sel' : '');
      tr.tabIndex = 0;
      var rankCell = tag('td', 'n', String(r.rank));
      var nameCell = tag('td', '', r.name);
      if (r.watchlist) nameCell.appendChild(tag('span', 'tag', 'watchlist'));
      var change = r.change_7d;
      var changeCell = tag(
        'td',
        'n ' + (change > 0 ? 'up' : change < 0 ? 'down' : ''),
        change == null ? 'n/a' : (change > 0 ? '+' : '') + change.toFixed(1) + '%',
      );
      var cells = [
        rankCell,
        nameCell,
        tag('td', '', r.category || 'Uncategorised'),
        tag('td', 'n', usd(r.tvl_usd)),
        changeCell,
        tag('td', 'n', String(r.age_days)),
        tag('td', 'n', usd(r.implied_value_usd)),
      ];
      cells.forEach(function (c) { tr.appendChild(c); });
      var pick = function () {
        filters.selected = r.slug;
        location.hash = r.slug;
        renderBoard();
      };
      tr.addEventListener('click', pick);
      tr.addEventListener('keydown', function (e) { if (e.key === 'Enter') pick(); });
      tbody.appendChild(tr);
    });
    byId('count').textContent = visible.length + ' of ' + ROWS.length + ' shown';
    renderDetail();
  }

  function renderDetail() {
    var panel = byId('detail');
    panel.textContent = '';
    var found = ROWS.filter(function (x) { return x.slug === filters.selected; })[0];
    if (!found) {
      panel.appendChild(tag('p', 'empty', 'Select a protocol to see its implied value breakdown and farm plan.'));
      return;
    }
    panel.appendChild(tag('h2', '', '#' + found.rank + ' ' + found.name));
    panel.appendChild(tag(
      'p',
      'note',
      found.name + ' records no token in the snapshot. ' +
        (found.category || 'Uncategorised') + ' on ' +
        ((found.chains || []).slice(0, 5).join(', ') || 'unknown chains') + '.',
    ));
    var grid = tag('div', 'kv');
    [
      ['Implied value', usd(found.implied_value_usd)],
      ['TVL', usd(found.tvl_usd)],
      ['Multiple', found.multiple + 'x'],
      ['Score', found.score.toFixed(3)],
      ['Age without token', found.age_days + ' days'],
      ['Listed', found.listed_at || 'n/a'],
    ].forEach(function (pair) {
      var cell = tag('div');
      cell.appendChild(tag('span', '', pair[0]));
      cell.appendChild(document.createTextNode(pair[1]));
      grid.appendChild(cell);
    });
    panel.appendChild(grid);
    panel.appendChild(tag('h3', '', 'Farm steps'));
    var list = tag('ol');
    found.farm_steps.forEach(function (s) { list.appendChild(tag('li', '', s)); });
    panel.appendChild(list);
  }

  byId('q').addEventListener('input', function (e) { filters.text = e.target.value; renderBoard(); });
  byId('cat').addEventListener('change', function (e) { filters.category = e.target.value; renderBoard(); });
  byId('chain').addEventListener('change', function (e) { filters.chain = e.target.value; renderBoard(); });
  byId('wl').addEventListener('change', function (e) { filters.watchlistOnly = e.target.checked; renderBoard(); });
  if (location.hash.length > 1) filters.selected = decodeURIComponent(location.hash.slice(1));
  renderBoard();
})();
