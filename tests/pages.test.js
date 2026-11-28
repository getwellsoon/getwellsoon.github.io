'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const NOT_CLINICS = new Set(['find', 'signup', 'assets', 'tests', 'node_modules']);

const folders = fs.readdirSync(root, { withFileTypes: true })
  .filter((d) => d.isDirectory() && !d.name.startsWith('.') && !NOT_CLINICS.has(d.name) && fs.existsSync(path.join(root, d.name, 'index.html')))
  .map((d) => d.name);

test('there is at least one clinic page', () => assert.ok(folders.length >= 1));

test('every clinic folder is a valid clinic ID and sets matching GWS_CLINIC (or redirects to a folder that does)', () => {
  for (const f of folders) {
    assert.match(f, /^[a-z0-9]+(-[a-z0-9]+)*$/, `${f} is a valid clinic ID`);
    const html = read(`${f}/index.html`);
    const m = /window\.GWS_CLINIC = '([^']*)'/.exec(html);
    if (m) { assert.equal(m[1], f, `${f}/index.html sets its own ID`); continue; }
    const target = /location\.replace\('\.\.\/([a-z0-9-]+)\/'/.exec(html);
    assert.ok(target, `${f} must either set GWS_CLINIC or redirect`);
    assert.ok(folders.includes(target[1]), `${f} redirects to ${target[1]}, which must exist`);
  }
});

test('special pages are wired correctly', () => {
  assert.match(read('find/index.html'), /window\.GWS_CLINIC = ''/);
  assert.match(read('signup/index.html'), /window\.GWS_SIGNUP = true/);
  const nf = read('404.html');
  assert.match(nf, /window\.GWS_FROM_PATH = true/);
  assert.match(nf, /href="\/assets\/frame\.css/);          // absolute: the 404 page is served at any depth
  assert.match(nf, /src="\/assets\/frame\.js/);
});

test('every page loads frame.js/css with the same cache-busting version', () => {
  const pages = ['404.html', 'find/index.html', 'signup/index.html', ...folders.filter((f) => !/location\.replace/.test(read(f + '/index.html'))).map((f) => f + '/index.html')];
  const versions = new Set();
  for (const p of pages) {
    const html = read(p);
    const found = [...html.matchAll(/frame\.(?:js|css)\?v=(\d+)/g)].map((m) => m[1]);
    assert.equal(found.length, 2, `${p} loads both assets with ?v=`);
    found.forEach((v) => versions.add(v));
  }
  assert.equal(versions.size, 1, `all pages use one version, got ${[...versions]}`);
});

test('pages are not indexed by search engines and have a mobile viewport', () => {
  for (const p of ['find/index.html', 'signup/index.html', '404.html', ...folders.map((f) => f + '/index.html')]) {
    const html = read(p);
    assert.match(html, /name="viewport"/, p);
    assert.match(html, /name="robots" content="noindex"/, p);
  }
});

test('the old long clinic path still redirects to the short one', () => {
  if (!fs.existsSync(path.join(root, 'dr-rane-homepathy-clinic'))) return;
  const html = read('dr-rane-homepathy-clinic/index.html');
  assert.match(html, /url=\.\.\/drrane\//);
  assert.match(html, /location\.replace\('\.\.\/drrane\/' \+ location\.search\)/);
});

test('no secrets are committed in the site', () => {
  const files = ['assets/frame.js', 'assets/frame.css', '404.html', 'find/index.html', 'signup/index.html'];
  for (const f of files) assert.doesNotMatch(read(f), /password|secret|token|api[_-]?key/i, f);
});

// ── new-clinic.sh ────────────────────────────────────────────────────────────
function sandbox() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'gws-pages-'));
  fs.mkdirSync(path.join(d, 'find')); fs.mkdirSync(path.join(d, 'assets'));
  fs.copyFileSync(path.join(root, 'new-clinic.sh'), path.join(d, 'new-clinic.sh'));
  fs.copyFileSync(path.join(root, 'find', 'index.html'), path.join(d, 'find', 'index.html'));
  return d;
}
const run = (d, ...args) => { try { return { ok: true, out: execFileSync('bash', [path.join(d, 'new-clinic.sh'), ...args], { encoding: 'utf8', stdio: 'pipe' }) }; }
  catch (e) { return { ok: false, err: String(e.stderr) }; } };

test('new-clinic.sh creates a page for the clinic with the right ID and title', () => {
  const d = sandbox();
  const r = run(d, 'gupta', 'Gupta Clinic');
  assert.ok(r.ok, r.err);
  assert.match(r.out, /getwellsoon\.github\.io\/gupta\//);
  const html = fs.readFileSync(path.join(d, 'gupta', 'index.html'), 'utf8');
  assert.match(html, /window\.GWS_CLINIC = 'gupta'/);
  assert.match(html, /<title>Gupta Clinic · GetWellSoon<\/title>/);
});

test('new-clinic.sh refuses bad or duplicate IDs', () => {
  const d = sandbox();
  for (const id of ['Gupta', 'has space', 'a/b', '../x', '']) assert.equal(run(d, id).ok, false, JSON.stringify(id));
  assert.ok(run(d, 'gupta').ok);
  assert.equal(run(d, 'gupta').ok, false);
});
