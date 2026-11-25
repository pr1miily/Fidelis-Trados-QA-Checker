// Fidelis User Guide: search, mobile menu, "On this page" highlight and image zoom. No dependencies.
(function () {
  'use strict';
  var index = window.GUIDE_INDEX || [];

  function escapeHtml(text) {
    return String(text).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  // "checking" finds "check", "filters" finds "filter": drop a common English ending from longer words.
  function stem(word) {
    return word.length > 5 ? word.replace(/(ing|ed|es|s)$/, '') : word;
  }

  function terms(query) {
    return query.toLowerCase().split(/[^\p{L}\p{N}%]+/u).filter(function (t) { return t.length > 1; }).map(stem);
  }

  // Short terms ("TM", "TB", "QA") must start a word, so "tm" does not find "html".
  function has(text, word) {
    var lower = text.toLowerCase();
    if (word.length > 3) return lower.indexOf(word) !== -1;
    return new RegExp('(^|[^\\p{L}\\p{N}])' + word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'u').test(lower);
  }

  /** Every term must appear somewhere; title and keyword hits weigh most. */
  function search(query) {
    var words = terms(query);
    if (!words.length) return [];
    var results = [];
    index.forEach(function (a) {
      var fields = [[a.title, 12], [a.keywords, 8], [a.headings, 6], [a.summary, 4], [a.category, 2], [a.text, 1]];
      var score = 0;
      for (var i = 0; i < words.length; i++) {
        var s = 0;
        for (var j = 0; j < fields.length; j++) if (has(fields[j][0], words[i])) s += fields[j][1];
        if (!s) return;
        score += s;
      }
      // The section whose heading matches the most terms.
      var section = null;
      var best = 0;
      a.sections.forEach(function (sec) {
        var n = words.filter(function (w) { return has(sec[1], w); }).length;
        if (n > best) { best = n; section = sec; }
      });
      results.push({ a: a, score: score, section: section, words: words });
    });
    return results.sort(function (x, y) { return y.score - x.score; });
  }

  function highlight(text, words) {
    var html = escapeHtml(text);
    words.forEach(function (w) {
      html = html.replace(new RegExp('(' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi'), '<mark>$1</mark>');
    });
    return html;
  }

  function snippet(r) {
    var text = r.a.text;
    var lower = text.toLowerCase();
    var at = -1;
    r.words.forEach(function (w) { var i = lower.indexOf(w); if (i !== -1 && (at === -1 || i < at)) at = i; });
    if (at === -1 || r.a.summary.toLowerCase().indexOf(r.words[0]) !== -1) return highlight(r.a.summary, r.words);
    var start = Math.max(0, at - 70);
    return (start ? '…' : '') + highlight(text.slice(start, at + 130), r.words) + '…';
  }

  function href(r) {
    return r.a.slug + '.html' + (r.section ? '#' + r.section[0] : '');
  }

  // ---------- Search box ----------
  var input = document.getElementById('kb-q');
  var box = document.getElementById('kb-results');
  var active = -1;

  function close() {
    box.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    active = -1;
  }

  function show() {
    var q = input.value.trim();
    if (q.length < 2) return close();
    var results = search(q);
    active = -1;
    if (!results.length) {
      box.innerHTML = '<div class="kb-empty">No article matches “' + escapeHtml(q) + '”. Try another word, or browse the topics on the left.</div>';
    } else {
      box.innerHTML = results.slice(0, 7).map(function (r, i) {
        return '<a class="kb-result" role="option" id="kb-r' + i + '" href="' + href(r) + '"><small>' + escapeHtml(r.a.category) + (r.section ? ' · ' + escapeHtml(r.section[1]) : '') + '</small><strong>' + highlight(r.a.title, r.words) + '</strong><span>' + snippet(r) + '</span></a>';
      }).join('') + '<a class="kb-all" href="search.html?q=' + encodeURIComponent(q) + '">See all ' + results.length + ' result' + (results.length === 1 ? '' : 's') + '</a>';
    }
    box.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  }

  function move(step) {
    var items = box.querySelectorAll('.kb-result');
    if (!items.length) return;
    active = (active + step + items.length) % items.length;
    items.forEach(function (item, i) { item.setAttribute('aria-selected', i === active ? 'true' : 'false'); });
    input.setAttribute('aria-activedescendant', items[active].id);
    items[active].scrollIntoView({ block: 'nearest' });
  }

  if (input) {
    input.addEventListener('input', show);
    input.addEventListener('focus', show);
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
      else if (e.key === 'Escape') { close(); input.blur(); }
      else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); box.querySelectorAll('.kb-result')[active].click(); }
    });
    document.addEventListener('click', function (e) { if (!e.target.closest('.kb-search')) close(); });
    document.addEventListener('keydown', function (e) {
      if (e.key === '/' && !/input|textarea/i.test(document.activeElement.tagName)) { e.preventDefault(); input.focus(); }
    });
  }

  // ---------- Search page ----------
  var list = document.getElementById('kb-search-page');
  if (list) {
    var q = new URLSearchParams(location.search).get('q') || '';
    input.value = q;
    var results = search(q);
    document.getElementById('kb-search-summary').textContent = q
      ? results.length + ' article' + (results.length === 1 ? '' : 's') + ' found for “' + q + '”.'
      : 'Type what you are looking for in the search box above.';
    list.innerHTML = results.map(function (r) {
      return '<li><a href="' + href(r) + '">' + highlight(r.a.title, r.words) + '</a><small>' + escapeHtml(r.a.category) + (r.section ? ' · ' + escapeHtml(r.section[1]) : '') + '</small><p>' + snippet(r) + '</p></li>';
    }).join('');
  }

  // ---------- Mobile menu ----------
  var menu = document.querySelector('.kb-menu');
  var sidebar = document.getElementById('kb-sidebar');
  if (menu && sidebar) {
    menu.addEventListener('click', function () {
      var open = sidebar.classList.toggle('open');
      menu.setAttribute('aria-expanded', String(open));
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && sidebar.classList.contains('open')) { sidebar.classList.remove('open'); menu.setAttribute('aria-expanded', 'false'); menu.focus(); }
    });
  }
  var current = sidebar && sidebar.querySelector('a.current');
  if (current) current.scrollIntoView({ block: 'center' });

  // ---------- On this page ----------
  var tocLinks = document.querySelectorAll('.kb-toc a');
  if (tocLinks.length && 'IntersectionObserver' in window) {
    var byId = {};
    tocLinks.forEach(function (a) { byId[a.getAttribute('href').slice(1)] = a; });
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        tocLinks.forEach(function (a) { a.classList.remove('active'); });
        var link = byId[entry.target.id];
        if (link) link.classList.add('active');
      });
    }, { rootMargin: '-70px 0px -70% 0px' });
    Object.keys(byId).forEach(function (id) { var h = document.getElementById(id); if (h) observer.observe(h); });
  }

  // ---------- Image zoom ----------
  document.addEventListener('click', function (e) {
    var link = e.target.closest('a.zoom');
    if (!link) return;
    e.preventDefault();
    var overlay = document.createElement('div');
    overlay.className = 'kb-lightbox';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-label', 'Enlarged image');
    overlay.innerHTML = '<img src="' + link.getAttribute('href') + '" alt="' + escapeHtml(link.querySelector('img').alt) + '"><button type="button">Close (Esc)</button>';
    function shut() { overlay.remove(); document.removeEventListener('keydown', onKey); link.focus(); }
    function onKey(ev) { if (ev.key === 'Escape') shut(); }
    overlay.addEventListener('click', shut);
    document.addEventListener('keydown', onKey);
    document.body.appendChild(overlay);
    overlay.querySelector('button').focus();
  });
})();
