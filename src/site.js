/* Stroud Commons site behaviour: expiring asks, ask filters, directory search, sign-up forms, menus. */
(function () {
  var today = new Date();
  today.setHours(0, 0, 0, 0);

  // 1. Asks expire on their end date (data-until="YYYY-MM-DD"), so nothing out of date stays up.
  var asks = Array.prototype.slice.call(document.querySelectorAll('.ask[data-until]'));
  var expired = 0;
  asks.forEach(function (a) {
    var until = new Date(a.getAttribute('data-until') + 'T23:59:59');
    if (until < today) { a.hidden = true; a.setAttribute('data-expired', ''); expired++; }
  });
  var note = document.getElementById('expired-note');
  if (note && expired) {
    note.textContent = expired === 1
      ? 'One ask has passed its end date and is hidden automatically.'
      : expired + ' asks have passed their end date and are hidden automatically.';
  }

  // 2. Filter asks by kind (only the ask buttons, not the directory or story chips).
  var filters = document.querySelectorAll('.filter[data-kind]');
  var allAsks = document.querySelectorAll('.asks .ask');
  var empty = document.getElementById('asks-empty');
  filters.forEach(function (f) {
    f.addEventListener('click', function () {
      var kind = f.getAttribute('data-kind');
      filters.forEach(function (x) { x.setAttribute('aria-pressed', x === f ? 'true' : 'false'); });
      var shown = 0;
      allAsks.forEach(function (a) {
        var show = !a.hasAttribute('data-expired') && (kind === 'all' || a.getAttribute('data-kind') === kind);
        a.hidden = !show;
        if (show) shown++;
      });
      if (empty) empty.hidden = shown > 0;
    });
  });

  // 3. Directory: search by text and filter by theme.
  var search = document.getElementById('dir-search');
  var themes = document.querySelectorAll('.theme-chip');
  var entries = document.querySelectorAll('.entry');
  var dirEmpty = document.getElementById('dir-empty');
  var activeTheme = 'all';
  function applyDir() {
    var q = search ? search.value.trim().toLowerCase() : '';
    var shown = 0;
    entries.forEach(function (e) {
      var okTheme = activeTheme === 'all' || e.getAttribute('data-theme') === activeTheme;
      var okText = !q || e.textContent.toLowerCase().indexOf(q) !== -1;
      e.hidden = !(okTheme && okText);
      if (!e.hidden) shown++;
    });
    if (dirEmpty) dirEmpty.hidden = shown > 0;
  }
  if (search) search.addEventListener('input', applyDir);
  themes.forEach(function (t) {
    t.addEventListener('click', function () {
      activeTheme = t.getAttribute('data-theme');
      themes.forEach(function (x) { x.setAttribute('aria-pressed', x === t ? 'true' : 'false'); });
      applyDir();
    });
  });

  // 4. Stories page: filter by topic. The topic is kept in the address (stories.html#climbing) so it can be linked.
  var chips = document.querySelectorAll('.topic-chip');
  var rows = document.querySelectorAll('.story-row');
  var groups = document.querySelectorAll('.year-group');
  var storiesEmpty = document.getElementById('stories-empty');
  function showTopic(topic) {
    var shown = 0;
    chips.forEach(function (c) { c.setAttribute('aria-pressed', c.getAttribute('data-topic') === topic ? 'true' : 'false'); });
    rows.forEach(function (r) {
      r.hidden = topic !== 'all' && r.getAttribute('data-topic') !== topic;
      if (!r.hidden) shown++;
    });
    groups.forEach(function (g) { g.hidden = !g.querySelector('.story-row:not([hidden])'); });
    if (storiesEmpty) storiesEmpty.hidden = shown > 0;
  }
  if (chips.length) {
    chips.forEach(function (c) {
      c.addEventListener('click', function () {
        var topic = c.getAttribute('data-topic');
        showTopic(topic);
        history.replaceState(null, '', topic === 'all' ? location.pathname : '#' + topic);
      });
    });
    var fromHash = location.hash.slice(1);
    if (fromHash && document.querySelector('.topic-chip[data-topic="' + fromHash.replace(/[^a-z-]/g, '') + '"]')) showTopic(fromHash);
  }

  // 5. Stories more than a year old say so, in case details have changed.
  var story = document.querySelector('article[data-published]');
  var oldNote = document.querySelector('.old-note');
  if (story && oldNote) {
    var published = new Date(story.getAttribute('data-published') + 'T12:00:00');
    var yearAgo = new Date(today);
    yearAgo.setFullYear(yearAgo.getFullYear() - 1);
    if (published < yearAgo) {
      oldNote.textContent = 'This article is from ' + published.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) + '. Some details may have changed since.';
      oldNote.hidden = false;
    }
  }

  // 6. Article sign-up. The button opens the MailPoet form from WordPress in its place.
  // The form tells us its height once it has loaded; until then it stays out of sight.
  document.querySelectorAll('[data-signup]').forEach(function (box) {
    var link = box.querySelector('.btn');
    var msg = box.querySelector('.form-msg');
    var help = box.querySelector('.signup-help');
    link.addEventListener('click', function (ev) {
      if (ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
      ev.preventDefault();
      var frame = document.createElement('iframe');
      frame.className = 'signup-frame';
      frame.title = 'Sign up for new articles';
      frame.src = link.href;
      var ready = false;
      var formHeight = 0;
      // MailPoet's form is 416px wide, so it's scaled down to fit phones. Google's spam-check badge
      // sits in the bottom right corner: it gets 84px beside the form, or 76px below it on phones.
      var fit = function () {
        if (!formHeight) return;
        var beside = box.clientWidth >= 500;
        var scale = Math.min(1, box.clientWidth / 416);
        var height = formHeight + (beside ? 0 : 76);
        frame.style.width = (beside ? 500 : 416) + 'px';
        frame.style.height = height + 'px';
        frame.style.transform = scale < 1 ? 'scale(' + scale + ')' : '';
        frame.style.marginBottom = scale < 1 ? -height * (1 - scale) + 'px' : '';
      };
      window.addEventListener('resize', fit);
      var slow = setTimeout(function () { msg.textContent = ''; help.hidden = false; }, 8000);
      window.addEventListener('message', function (e) {
        var height = e.source === frame.contentWindow && e.data ? parseInt(e.data.MailPoetIframeHeight, 10) : 0;
        if (!height) return;
        formHeight = height;
        fit();
        if (ready) return;
        ready = true;
        clearTimeout(slow);
        msg.textContent = '';
        help.hidden = true;
        frame.focus();
      });
      link.hidden = true;
      msg.textContent = 'Opening the sign-up form…';
      box.insertBefore(frame, msg);
    });
  });

  // 7. Contact form: pick the topic from the link (?about=housing), then send through Web3Forms.
  var contact = document.querySelector('form[data-contact]');
  if (contact) {
    var about = new URLSearchParams(location.search).get('about');
    var topic = contact.querySelector('select[name="topic"]');
    var match = about && topic.querySelector('option[data-key="' + about.replace(/[^a-z0-9-]/gi, '') + '"]');
    if (match) match.selected = true;

    contact.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (contact.hasAttribute('data-off')) return;
      var msg = contact.querySelector('.form-msg');
      var button = contact.querySelector('button[type="submit"]');
      var data = Object.fromEntries(new FormData(contact));
      if (data.botcheck) return;
      delete data.botcheck;
      delete data.redirect;
      data.subject = 'Stroud Commons website: ' + data.topic;
      button.disabled = true;
      msg.classList.remove('error');
      msg.textContent = 'Sending…';
      fetch(contact.action, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(data)
      })
        .then(function (res) { return res.json().then(function (json) { return { ok: res.ok && json.success !== false, json: json }; }); })
        .then(function (result) {
          if (!result.ok) throw new Error(result.json.message || 'not sent');
          var done = contact.parentNode.querySelector('.contact-done');
          contact.hidden = true;
          done.hidden = false;
          done.focus();
        })
        .catch(function () {
          button.disabled = false;
          msg.classList.add('error');
          msg.textContent = "Sorry, your message didn't send. Please try again in a minute, or email us at the address below.";
        });
    });
  }

  // 8. Festival page: show the speakers from one year. The year is kept in the address (festival.html#2025) so it can be linked.
  var yearChips = document.querySelectorAll('.year-chip');
  var speakers = document.querySelectorAll('#speakers .speaker-card');
  function showYear(year) {
    yearChips.forEach(function (c) { c.setAttribute('aria-pressed', c.getAttribute('data-year') === year ? 'true' : 'false'); });
    speakers.forEach(function (s) {
      s.hidden = year !== 'all' && (' ' + s.getAttribute('data-years') + ' ').indexOf(' ' + year + ' ') === -1;
    });
  }
  function yearFromHash() {
    var y = location.hash.slice(1).replace(/[^0-9]/g, '');
    return y && document.querySelector('.year-chip[data-year="' + y + '"]') ? y : null;
  }
  if (yearChips.length) {
    yearChips.forEach(function (c) {
      c.addEventListener('click', function () {
        var year = c.getAttribute('data-year');
        showYear(year);
        history.replaceState(null, '', year === 'all' ? location.pathname : '#' + year);
      });
    });
    if (yearFromHash()) showYear(yearFromHash());
    window.addEventListener('hashchange', function () { if (yearFromHash()) showYear(yearFromHash()); });
  }
})();

/* "Our commons" dropdown: close it on Escape, on a click elsewhere, or when another opens. */
(function () {
  var drops = Array.prototype.slice.call(document.querySelectorAll('.nav-drop'));
  if (!drops.length) return;
  document.addEventListener('click', function (e) {
    drops.forEach(function (d) { if (d.open && !d.contains(e.target)) d.open = false; });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    drops.forEach(function (d) {
      if (!d.open) return;
      d.open = false;
      if (d.contains(document.activeElement)) d.querySelector('summary').focus();
    });
  });
  drops.forEach(function (d) {
    d.addEventListener('toggle', function () {
      if (d.open) drops.forEach(function (o) { if (o !== d) o.open = false; });
    });
  });
})();
