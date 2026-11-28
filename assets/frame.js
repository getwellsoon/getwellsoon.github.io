// Loads the GetWellSoon Apps Script app full-screen inside this page.
// A clinic page sets window.GWS_CLINIC before loading this file; /find/ sets none (clinic picker).
(function () {
  'use strict';
  var EXEC = 'https://script.google.com/macros/s/AKfycbysb-fYvO0kDhHRzBbqgMU12eb2mf0cwPXJbsX_K0rXx-EKv9Q1UQWAK3BqfEdvkQ-Z/exec';
  var clinic = String(window.GWS_CLINIC || '').toLowerCase().replace(/[^a-z0-9-]/g, '');
  var admin = /(?:^|[?&])admin=1(?:&|$)/.test(location.search);
  var qs = [];
  if (clinic) qs.push('clinic=' + encodeURIComponent(clinic));
  if (clinic && admin) qs.push('admin=1');
  var src = EXEC + (qs.length ? '?' + qs.join('&') : '');

  var frame = document.getElementById('app');
  var direct = document.getElementById('direct');
  if (direct) direct.href = src;
  var timer = setTimeout(function () { document.body.classList.add('slow'); }, 8000);
  frame.addEventListener('load', function () { clearTimeout(timer); document.body.classList.add('ready'); });
  frame.src = src;
})();
