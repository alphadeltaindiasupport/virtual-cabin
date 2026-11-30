import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');

test('manifest is installable: name, start_url, standalone, 192/512 + maskable icons that exist', () => {
  const m = JSON.parse(read('manifest.webmanifest'));
  assert.equal(m.name, 'Virtual Cabin');
  assert.equal(m.start_url, './', 'relative start_url so GitHub Pages project sites work');
  assert.equal(m.scope, './');
  assert.equal(m.display, 'standalone');
  const sizes = m.icons.map((i) => i.sizes);
  assert.ok(sizes.includes('192x192') && sizes.includes('512x512'));
  assert.ok(m.icons.some((i) => i.purpose === 'maskable'));
  for (const icon of m.icons) assert.ok(existsSync(new URL(icon.src, root)), icon.src);
});

test('service worker precaches every shipped JS/CSS/icon file', () => {
  const sw = read('sw.js');
  const listed = new Set([...sw.matchAll(/'([^']+\.(?:js|css|png|svg|json|webmanifest|html))'/g)].map((m) => m[1]));
  const shipped = [
    ...readdirSync(new URL('js/', root)).map((f) => `js/${f}`),
    ...readdirSync(new URL('css/', root)).map((f) => `css/${f}`),
    ...readdirSync(new URL('icons/', root)).filter((f) => f !== 'icon-maskable.svg').map((f) => `icons/${f}`),
    'index.html',
    'manifest.webmanifest',
    'samples/simbrief-sample.json',
  ];
  for (const f of shipped) assert.ok(listed.has(f), `${f} missing from sw.js ASSETS`);
  for (const f of listed) assert.ok(existsSync(new URL(f, root)), `sw.js lists missing file ${f}`);
  assert.match(sw, /url\.origin !== self\.location\.origin\) return/, 'SimBrief requests bypass the cache');
});

test('index.html links manifest, icons and uses only relative URLs', () => {
  const html = read('index.html');
  assert.match(html, /rel="manifest" href="manifest\.webmanifest"/);
  assert.match(html, /apple-touch-icon/);
  assert.doesNotMatch(html, /(href|src)="\//, 'absolute paths break on GitHub Pages project sites');
});
