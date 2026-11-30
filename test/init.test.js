'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { runInit, wireScript, unwireScript, wireVite, unwireVite, detect } = require('../src/init');

function tmpProject(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shield-init-'));
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), typeof content === 'string' ? content : JSON.stringify(content, null, 2));
  }
  return dir;
}
const quiet = { log() {}, err() {} };
const flags = { obfuscate: false, fail: true };

test('build script wiring is idempotent and reversible', () => {
  const base = 'next build';
  const once = wireScript(base, '.next/static', flags);
  assert.strictEqual(once, 'next build && blitzhash-shield strip-maps .next/static && blitzhash-shield inspect .next/static --fail');
  assert.strictEqual(wireScript(once, '.next/static', flags), once);
  const obf = wireScript(once, '.next/static', { obfuscate: true, fail: true });
  assert.match(obf, /blitzhash-shield \.next\/static --in-place/);
  assert.strictEqual((obf.match(/strip-maps/g) || []).length, 1);
  assert.strictEqual(unwireScript(obf), base);
  assert.strictEqual(unwireScript('tsc -b && vite build'), 'tsc -b && vite build');
});

test('vite config wiring: single-line plugins array', () => {
  const src = "import react from '@vitejs/plugin-react'\nimport { defineConfig } from 'vite'\n\nexport default defineConfig({\n  plugins: [react()],\n})\n";
  const out = wireVite(src, flags, false);
  assert.match(out, /import blitzhashShield from '@blitzhash\/shield\/vite'\n/);
  assert.match(out, /plugins: \[react\(\), blitzhashShield\(\{ stripMaps: true, inspect: true, failOnFindings: true, obfuscate: false \}\)\]/);
  assert.strictEqual(wireVite(out, flags, false), out, 'idempotent');
  assert.strictEqual(unwireVite(out), src, 'reversible');
});

test('vite config wiring: multi-line array, trailing comma, multi-line import', () => {
  const src = "import {\n  defineConfig,\n} from 'vite';\nimport vue from '@vitejs/plugin-vue';\n\nexport default defineConfig({\n  plugins: [\n    vue(),\n  ],\n});\n";
  const out = wireVite(src, { obfuscate: true, fail: false }, false);
  assert.match(out, /vue\(\),\n    blitzhashShield\(\{[^}]*obfuscate: true \}\),\n  \]/);
  assert.ok(out.indexOf("from '@blitzhash/shield/vite'") > out.indexOf("@vitejs/plugin-vue"));
  assert.strictEqual(unwireVite(out), src);
});

test('vite config wiring: no plugins key, and CommonJS', () => {
  const esm = "import { defineConfig } from 'vite'\nexport default defineConfig({\n  base: '/',\n})\n";
  const out = wireVite(esm, flags, false);
  assert.match(out, /plugins: \[blitzhashShield\(/);
  const cjs = "const { defineConfig } = require('vite');\nmodule.exports = defineConfig({ plugins: [] });\n";
  const outCjs = wireVite(cjs, flags, true);
  assert.match(outCjs, /const blitzhashShield = require\('@blitzhash\/shield\/vite'\);/);
  assert.match(outCjs, /plugins: \[blitzhashShield\(/);
});

test('detect: Next.js, static export, Vite, monorepo root', () => {
  const next = tmpProject({ 'package.json': { scripts: { build: 'next build' }, dependencies: { next: '16.0.0' } }, 'package-lock.json': '{}' });
  const n = detect(next);
  assert.strictEqual(n.framework.id, 'next');
  assert.strictEqual(n.outDir, '.next/static');
  assert.strictEqual(n.pm, 'npm');
  const exp = tmpProject({ 'package.json': { dependencies: { next: '16' } }, 'next.config.mjs': "export default { output: 'export' }", 'pnpm-lock.yaml': '' });
  assert.strictEqual(detect(exp).outDir, 'out');
  assert.strictEqual(detect(exp).pm, 'pnpm');
  const vite = tmpProject({ 'package.json': { devDependencies: { vite: '8' } }, 'vite.config.ts': 'export default {}' });
  assert.strictEqual(detect(vite).mode, 'vite-plugin');
  const mono = tmpProject({ 'package.json': { workspaces: ['apps/*'] }, 'apps/web/package.json': { dependencies: { next: '16' } } });
  assert.strictEqual(runInit(['--cwd', mono, '--no-install'], quiet), 1);
});

test('runInit edits a Next.js project, then --remove restores it', () => {
  const dir = tmpProject({ 'package.json': { name: 'x', scripts: { build: 'next build', start: 'next start' }, dependencies: { next: '16.0.0' } } });
  const original = fs.readFileSync(path.join(dir, 'package.json'), 'utf8');
  assert.strictEqual(runInit(['--cwd', dir, '--no-install', '--obfuscate'], quiet), 0);
  const pj = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  assert.match(pj.scripts.build, /^next build && blitzhash-shield strip-maps \.next\/static && blitzhash-shield \.next\/static --in-place && blitzhash-shield inspect \.next\/static --fail$/);
  assert.strictEqual(pj.scripts.start, 'next start');
  assert.strictEqual(runInit(['--cwd', dir, '--no-install', '--obfuscate'], quiet), 0);
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).scripts.build, pj.scripts.build);
  assert.strictEqual(runInit(['--cwd', dir, '--remove'], quiet), 0);
  assert.strictEqual(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'), original);
});

test('runInit --dry-run writes nothing; SvelteKit without --dir asks for it', () => {
  const dir = tmpProject({ 'package.json': { scripts: { build: 'next build' }, dependencies: { next: '16' } } });
  const before = fs.readFileSync(path.join(dir, 'package.json'), 'utf8');
  assert.strictEqual(runInit(['--cwd', dir, '--dry-run'], quiet), 0);
  assert.strictEqual(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'), before);
  const kit = tmpProject({ 'package.json': { scripts: { build: 'vite build' }, devDependencies: { '@sveltejs/kit': '2', vite: '7' } }, 'vite.config.ts': 'export default {}' });
  assert.strictEqual(runInit(['--cwd', kit, '--no-install'], quiet), 1);
  assert.strictEqual(runInit(['--cwd', kit, '--no-install', '--dir', 'build'], quiet), 0);
});

test('obfuscating a directory with --in-place overwrites files, no .shield.js copies', () => {
  const { shieldPaths } = require('../src');
  const dir = tmpProject({ 'assets/app.js': 'function hello(name){return "hi "+name}\nconsole.log(hello("a"));\n' });
  shieldPaths(dir, { inPlace: true, seed: 1 });
  const files = fs.readdirSync(path.join(dir, 'assets'));
  assert.deepStrictEqual(files, ['app.js']);
  assert.match(fs.readFileSync(path.join(dir, 'assets/app.js'), 'utf8'), /ACCESS_RESTRICTED_DENIED/);
});

test('docs pin the install tag that matches package.json version', () => {
  const v = require('../package.json').version;
  for (const f of ['README.md', 'AGENTS.md', 'llms.txt', '.cursor/rules/blitzhash-shield.mdc']) {
    const text = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    const tags = text.match(/BlitzHash-shield#v[0-9.]+/g) || [];
    assert.ok(tags.length > 0, `${f} has an install tag`);
    for (const t of tags) assert.strictEqual(t, `BlitzHash-shield#v${v}`, `${f}: ${t}`);
  }
});
