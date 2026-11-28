'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'assets', 'frame.js'), 'utf8');

/** Loads assets/frame.js into a fake browser. */
function load({ pathname = '/', search = '', win = {}, inner = [] } = {}) {
  const log = { src: null, urls: [], pushes: [], title: '', warns: [], bodyClasses: [], direct: null };
  const frameEl = {
    contentWindow: { frames: inner },
    addEventListener(type, fn) { if (type === 'load') frameEl._load = fn; },
    set src(v) { log.src = v; },
  };
  const w = { ...win, addEventListener(type, fn) { w['_' + type] = fn; } };
  const doc = {
    get title() { return log.title; }, set title(v) { log.title = v; },
    body: { classList: { add: (c) => log.bodyClasses.push(c) } },
    getElementById: (id) => (id === 'direct' ? { set href(v) { log.direct = v; } } : frameEl),
  };
  const ctx = {
    window: w, document: doc, location: { pathname, search }, history: { replaceState(a, b, u) { log.urls.push(u); }, pushState(a, b, u) { log.pushes.push(u); } },
    console: { warn: (...a) => log.warns.push(a.join(' ')) }, setTimeout: () => 1, clearTimeout() {}, encodeURIComponent,
  };
  vm.createContext(ctx); vm.runInContext(SRC, ctx);
  return { log, win: w, frameEl };
}
const query = (src) => (src.split('/exec')[1] || '');

test('the app URL is a Google Apps Script web app /exec URL', () => {
  const { log } = load({ win: { GWS_CLINIC: 'drrane' } });
  assert.match(log.src, /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec/);
});

test('a clinic page loads the app with ?clinic=<id> (never ?c=, which Google rejects)', () => {
  const { log } = load({ win: { GWS_CLINIC: 'drrane' } });
  assert.equal(query(log.src), '?clinic=drrane');
  assert.doesNotMatch(log.src, /[?&]c=/);
});

test('?admin=1 on the page is passed through only for a clinic page', () => {
  assert.equal(query(load({ win: { GWS_CLINIC: 'drrane' }, search: '?admin=1' }).log.src), '?clinic=drrane&admin=1');
  assert.equal(query(load({ win: { GWS_CLINIC: 'drrane' }, search: '?admin=0' }).log.src), '?clinic=drrane');
  assert.equal(query(load({ win: { GWS_CLINIC: '' }, search: '?admin=1' }).log.src), '');
});

test('the finder page loads the app with no clinic, the signup page asks for signup', () => {
  assert.equal(query(load({ win: { GWS_CLINIC: '' } }).log.src), '');
  assert.equal(query(load({ win: { GWS_SIGNUP: true } }).log.src), '?signup=1');
});

test('clinic IDs are sanitised before going into the URL', () => {
  assert.equal(query(load({ win: { GWS_CLINIC: 'DrRane&evil=1' } }).log.src), '?clinic=drraneevil1');
});

test('404 fallback takes the clinic from the first path segment', () => {
  const q = (pathname) => query(load({ pathname, win: { GWS_FROM_PATH: true } }).log.src);
  assert.equal(q('/gupta/'), '?clinic=gupta');
  assert.equal(q('/gupta'), '?clinic=gupta');
  assert.equal(q('/gupta/anything/else'), '?clinic=gupta');
  assert.equal(q('/'), '');
  assert.equal(q('/find/'), '');
  assert.equal(q('/signup/'), '');
  assert.equal(q('/assets/x'), '');
  assert.equal(q('/logo.png'), '');
  assert.equal(q('/Has Spaces/'), '');
});

test('the loading screen clears when the app has loaded', () => {
  const { log, frameEl } = load({ win: { GWS_CLINIC: 'drrane' } });
  frameEl._load();
  assert.deepEqual(log.bodyClasses, ['ready']);
});

test('the "open directly" fallback link points at the same app URL', () => {
  const { log } = load({ win: { GWS_CLINIC: 'drrane' } });
  assert.equal(log.direct, log.src);
});

// ── address bar follows clinic changes made inside the app ──────────────────
const msg = (env, event) => { env.log.urls.length = 0; env.win.GWS_onMessage(event); return env.log.urls; };
const GOOGLE = 'https://n-abc123-0lu-script.googleusercontent.com';

test('a clinic-change message from the app updates the address bar and title', () => {
  const env = load({ pathname: '/drrane/', win: { GWS_CLINIC: 'drrane' } });
  assert.deepEqual(msg(env, { origin: GOOGLE, source: {}, data: { gws: 'clinic', id: 'gupta', name: 'Gupta Clinic' } }), ['/gupta/']);
  assert.equal(env.log.title, 'Gupta Clinic · GetWellSoon');
});

test('a message from a frame nested in our iframe is accepted even if its origin is hidden', () => {
  const nested = {};
  const env = load({ pathname: '/drrane/', win: { GWS_CLINIC: 'drrane' }, inner: [{}, nested] });
  assert.deepEqual(msg(env, { origin: 'null', source: nested, data: { gws: 'clinic', id: 'gupta' } }), ['/gupta/']);
});

test('messages from strangers are ignored (and logged)', () => {
  const env = load({ pathname: '/drrane/', win: { GWS_CLINIC: 'drrane' } });
  for (const origin of ['https://evil.com', 'https://googleusercontent.com.evil.com', 'http://x.googleusercontent.com', 'null']) {
    assert.deepEqual(msg(env, { origin, source: {}, data: { gws: 'clinic', id: 'gupta' } }), [], origin);
  }
  assert.ok(env.log.warns.length >= 4);
});

test('malformed messages are ignored', () => {
  const env = load({ pathname: '/drrane/', win: { GWS_CLINIC: 'drrane' } });
  for (const data of [null, 'text', {}, { gws: 'other', id: 'x' }, { gws: 'clinic' }, { gws: 'clinic', id: '../etc' },
    { gws: 'clinic', id: 'a/b' }, { gws: 'clinic', id: 'x'.repeat(41) }, { gws: 'clinic', id: 'UPPER' }]) {
    assert.deepEqual(msg(env, { origin: GOOGLE, source: {}, data }), [], JSON.stringify(data));
  }
});

test('no history change when already on that clinic path', () => {
  const env = load({ pathname: '/gupta/', win: { GWS_CLINIC: 'gupta' } });
  assert.deepEqual(msg(env, { origin: GOOGLE, source: {}, data: { gws: 'clinic', id: 'gupta' } }), []);
});

// ── signup / picker views and the browser Back button ───────────────────────
const view = (env, v, extra = {}) => { env.log.urls.length = 0; env.log.pushes.length = 0; env.win.GWS_onMessage({ origin: GOOGLE, source: {}, data: { gws: 'view', view: v, ...extra } }); return { replaced: [...env.log.urls], pushed: [...env.log.pushes] }; };

test('opening the signup form pushes /signup/ so the browser Back button returns to the previous page', () => {
  const env = load({ pathname: '/drrane/', win: { GWS_CLINIC: 'drrane' } });
  assert.deepEqual(view(env, 'signup'), { replaced: [], pushed: ['/signup/'] });
  assert.equal(env.log.title, 'Register your clinic · GetWellSoon');
});

test('showing the clinic picker replaces the current entry with /find/', () => {
  const env = load({ pathname: '/signup/', win: { GWS_SIGNUP: true } });
  assert.deepEqual(view(env, 'picker'), { replaced: ['/find/'], pushed: [] });
  assert.equal(env.log.title, 'Find your clinic · GetWellSoon');
});

test('no history change when the address bar already matches the view', () => {
  assert.deepEqual(view(load({ pathname: '/signup/', win: { GWS_SIGNUP: true } }), 'signup'), { replaced: [], pushed: [] });
  assert.deepEqual(view(load({ pathname: '/find/', win: { GWS_CLINIC: '' } }), 'picker'), { replaced: [], pushed: [] });
});

test('view messages from strangers or with unknown view names are ignored', () => {
  const env = load({ pathname: '/drrane/', win: { GWS_CLINIC: 'drrane' } });
  for (const v of ['__proto__', 'constructor', 'toString', 'staff', '', undefined, 42]) {
    assert.deepEqual(view(env, v), { replaced: [], pushed: [] }, String(v));
  }
  env.log.pushes.length = 0;
  env.win.GWS_onMessage({ origin: 'https://evil.com', source: {}, data: { gws: 'view', view: 'signup' } });
  assert.deepEqual(env.log.pushes, []);
});

test('Back/Forward reloads the app for the page the address bar now shows', () => {
  const cases = { '/drrane/': '?clinic=drrane', '/signup/': '?signup=1', '/find/': '', '/': '', '/assets/': '', '/Bad Path/': '' };
  for (const [pathname, expected] of Object.entries(cases)) {
    const env = load({ pathname, win: { GWS_CLINIC: 'whatever' } });
    env.win._popstate();                      // the browser fired popstate; location now shows `pathname`
    assert.equal(query(env.log.src), expected, pathname);
  }
});

// ── staff mode in the address bar ───────────────────────────────────────────
test('admin view puts ?admin=1 (and the tab) in the clinic page URL, patient view removes it', () => {
  const env = load({ pathname: '/drrane/', win: { GWS_CLINIC: 'drrane' } });
  assert.deepEqual(view(env, 'admin', { tab: 'queue' }).replaced, ['/drrane/?admin=1']);
  assert.deepEqual(view(env, 'admin', { tab: 'book' }).replaced, ['/drrane/?admin=1&tab=book']);
  const back = load({ pathname: '/drrane/', search: '?admin=1&tab=links', win: { GWS_CLINIC: 'drrane' } });
  assert.deepEqual(view(back, 'patient').replaced, ['/drrane/']);
});

test('a refresh on ?admin=1&tab=book passes both to the app; unknown tabs are dropped', () => {
  assert.equal(query(load({ win: { GWS_CLINIC: 'drrane' }, search: '?admin=1&tab=book' }).log.src), '?clinic=drrane&admin=1&tab=book');
  assert.equal(query(load({ win: { GWS_CLINIC: 'drrane' }, search: '?admin=1&tab=evil' }).log.src), '?clinic=drrane&admin=1');
});

test('admin mode messages are ignored from strangers and on non-clinic pages', () => {
  const env = load({ pathname: '/find/', win: { GWS_CLINIC: '' } });
  assert.deepEqual(view(env, 'admin').replaced, []);
  const e2 = load({ pathname: '/drrane/', win: { GWS_CLINIC: 'drrane' } });
  e2.win.GWS_onMessage({ origin: 'https://evil.com', source: {}, data: { gws: 'view', view: 'admin' } });
  assert.deepEqual(e2.log.urls, []);
});
