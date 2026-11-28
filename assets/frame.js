// Loads the GetWellSoon Apps Script app full-screen inside this page.
// A clinic page sets window.GWS_CLINIC before loading this file; /find/ sets none (clinic picker).
(function () {
  'use strict';
  // On /404.html (served for any unknown path) the clinic ID is the first path segment.
  function pathClinic() {
    var seg = location.pathname.split('/')[1] || '';
    return /^[a-z0-9-]+$/.test(seg) && seg !== 'find' && seg !== 'assets' && seg !== 'signup' ? seg : '';
  }
  var EXEC = 'https://script.google.com/macros/s/AKfycbysb-fYvO0kDhHRzBbqgMU12eb2mf0cwPXJbsX_K0rXx-EKv9Q1UQWAK3BqfEdvkQ-Z/exec';
  var clinic = String(window.GWS_CLINIC || (window.GWS_FROM_PATH ? pathClinic() : '')).toLowerCase().replace(/[^a-z0-9-]/g, '');
  var admin = /(?:^|[?&])admin=1(?:&|$)/.test(location.search);
  var qs = [];
  if (clinic) qs.push('clinic=' + encodeURIComponent(clinic));
  var tabMatch = /(?:^|[?&])tab=(book|links)(?:&|$)/.exec(location.search);
  if (clinic && admin) qs.push('admin=1');
  if (clinic && admin && tabMatch) qs.push('tab=' + tabMatch[1]);
  if (window.GWS_SIGNUP) qs.push('signup=1');
  var src = EXEC + (qs.length ? '?' + qs.join('&') : '');

  // The app URL that matches a page path: /signup/ -> signup form, /find/ or / -> picker, /<id>/ -> that clinic.
  function srcForPath(p) {
    var seg = p.split('/')[1] || '';
    if (seg === 'signup') return EXEC + '?signup=1';
    if (!/^[a-z0-9-]+$/.test(seg) || seg === 'find' || seg === 'assets') return EXEC;
    return EXEC + '?clinic=' + encodeURIComponent(seg);
  }

  var frame = document.getElementById('app');
  var direct = document.getElementById('direct');
  if (direct) direct.href = src;
  var timer = setTimeout(function () { document.body.classList.add('slow'); }, 8000);
  frame.addEventListener('load', function () { clearTimeout(timer); document.body.classList.add('ready'); });
  frame.src = src;

  // The app (inside Google's sandbox frame) tells us when the user picks another clinic so the
  // address bar follows. Only same-origin history.replaceState is ever done, with a validated id.
  // The sender must be a frame nested inside our own iframe (or a googleusercontent.com origin).
  function fromApp(ev) {
    try {
      var inner = frame.contentWindow.frames;
      for (var i = 0; i < inner.length; i++) if (inner[i] === ev.source) return true;
    } catch (e) { /* cross-origin access is limited; fall through to the origin check */ }
    return /^https:\/\/[a-z0-9-]+\.googleusercontent\.com$/.test(ev.origin);
  }
  function onMessage(ev) {
    var d = ev.data;
    if (!d || d.gws !== 'clinic') return;
    if (!fromApp(ev)) { console.warn('GetWellSoon: ignored clinic message from', ev.origin); return; }
    if (typeof d.id !== 'string' || !/^[a-z0-9-]{1,40}$/.test(d.id)) return;
    var path = '/' + d.id + '/';
    if (location.pathname !== path) history.replaceState(null, '', path);
    if (d.name) document.title = String(d.name).slice(0, 80) + ' · GetWellSoon';
  }
  // View changes inside the app that are not a clinic: the signup form and the clinic picker.
  // Signup is a new history entry (so the browser Back button returns to the previous page);
  // the picker replaces the current entry.
  var VIEWS = { signup: { path: '/signup/', title: 'Register your clinic', push: true }, picker: { path: '/find/', title: 'Find your clinic', push: false } };
  // Staff mode lives in the query string of the clinic page (/<id>/?admin=1[&tab=book]) so a refresh,
  // bookmark or shared link returns to the same place; patient view drops the query again.
  function onModeMessage(ev) {
    var d = ev.data;
    if (!d || d.gws !== 'view' || (d.view !== 'admin' && d.view !== 'patient')) return;
    if (!fromApp(ev)) { console.warn('GetWellSoon: ignored view message from', ev.origin); return; }
    var seg = location.pathname.split('/')[1] || '';
    if (!/^[a-z0-9-]+$/.test(seg) || seg === 'find' || seg === 'assets' || seg === 'signup') return;
    var q = d.view === 'admin' ? '?admin=1' + (d.tab === 'book' || d.tab === 'links' ? '&tab=' + d.tab : '') : '';
    if (location.search !== q) history.replaceState(null, '', location.pathname + q);
  }
  function onViewMessage(ev) {
    var d = ev.data;
    if (!d || d.gws !== 'view' || !Object.prototype.hasOwnProperty.call(VIEWS, d.view)) return;
    if (!fromApp(ev)) { console.warn('GetWellSoon: ignored view message from', ev.origin); return; }
    var v = VIEWS[d.view];
    if (location.pathname !== v.path) (v.push ? history.pushState : history.replaceState).call(history, null, '', v.path);
    document.title = v.title + ' · GetWellSoon';
  }
  // Browser Back/Forward: reload the app for the page the address bar now shows.
  window.addEventListener('popstate', function () { frame.src = srcForPath(location.pathname); });
  window.addEventListener('message', function (ev) { onMessage(ev); onViewMessage(ev); onModeMessage(ev); });
  window.GWS_onMessage = function (ev) { onMessage(ev); onViewMessage(ev); onModeMessage(ev); };
  window.GWS_srcForPath = srcForPath;
})();
