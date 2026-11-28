'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'assets', 'frame.js'), 'utf8');

/** Loads assets/frame.js into a fake browser. */
function load({ pathname = '/', search = '', win = {}, inner = [] } = {}) {
  const log = { src: null, urls: [], title: '', warns: [], bodyClasses: [], direct: null };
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
    window: w, document: doc, location: { pathname, search }, history: { replaceState: (a, b, u) => log.urls.push(u) },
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
