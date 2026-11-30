'use strict';

/**
 * `blitzhash-shield init`: wire Shield into a host project's production build.
 *
 * Idempotent: running it again replaces Shield's own wiring and touches nothing else.
 * `--remove` takes Shield's wiring back out. `--dry-run` prints the plan and writes nothing.
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const pkg = require('../package.json');

const PKG_NAME = pkg.name; // @blitzhash/shield
const INSTALL_SPEC = `github:blitzhash360-web/BlitzHash-shield#v${pkg.version}`;
const BIN = 'blitzhash-shield';
const VITE_IMPORT = '@blitzhash/shield/vite';
const VITE_CONFIGS = ['vite.config.ts', 'vite.config.mts', 'vite.config.js', 'vite.config.mjs', 'vite.config.cjs', 'vite.config.cts'];
const NEXT_CONFIGS = ['next.config.ts', 'next.config.mjs', 'next.config.js', 'next.config.cjs', 'next.config.mts'];

// Frameworks whose own Vite pipeline we do not hook. They get the build-script wiring
// on their final client output folder instead (or need --dir when that folder varies).
const FRAMEWORKS = [
  { id: 'next', dep: 'next', label: 'Next.js' },
  { id: 'nuxt', dep: 'nuxt', label: 'Nuxt', outDir: '.output/public' },
  { id: 'astro', dep: 'astro', label: 'Astro', outDir: 'dist' },
  { id: 'react-router', dep: '@react-router/dev', label: 'React Router (framework mode)', outDir: 'build/client' },
  { id: 'remix', dep: '@remix-run/dev', label: 'Remix', outDir: 'build/client' },
  { id: 'sveltekit', dep: '@sveltejs/kit', label: 'SvelteKit', outDir: null },
  { id: 'solid-start', dep: '@solidjs/start', label: 'SolidStart', outDir: '.output/public' },
  { id: 'tanstack-start', dep: '@tanstack/react-start', label: 'TanStack Start', outDir: null },
  { id: 'angular', dep: '@angular/core', label: 'Angular', outDir: null },
  { id: 'cra', dep: 'react-scripts', label: 'Create React App', outDir: 'build' },
  { id: 'vue-cli', dep: '@vue/cli-service', label: 'Vue CLI', outDir: 'dist' },
  { id: 'parcel', dep: 'parcel', label: 'Parcel', outDir: 'dist' },
];

function parseInitArgs(argv) {
  const o = { obfuscate: null, fail: true, install: true, remove: false, dryRun: false, dir: null, cwd: process.cwd(), help: false, bad: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--obfuscate') o.obfuscate = true;
    else if (a === '--no-obfuscate') o.obfuscate = false;
    else if (a === '--no-fail') o.fail = false;
    else if (a === '--no-install') o.install = false;
    else if (a === '--remove') o.remove = true;
    else if (a === '--dry-run') o.dryRun = true;
    else if (a === '--help' || a === '-h') o.help = true;
    else if (a === '--dir' || a === '--cwd') {
      const v = argv[++i];
      if (!v) { o.bad = `${a} requires a path`; break; }
      if (a === '--dir') o.dir = v; else o.cwd = path.resolve(v);
    } else if (a.startsWith('--dir=')) o.dir = a.slice(6);
    else if (a.startsWith('--cwd=')) o.cwd = path.resolve(a.slice(6));
    else { o.bad = `Unknown init argument: ${a}`; break; }
  }
  if (o.obfuscate === null) o.obfuscate = false;
  return o;
}

function initHelp() {
  return `blitzhash-shield init — wire Shield into this project's production build

Usage:
  npx -y ${INSTALL_SPEC} init [options]

What it does (idempotent):
  1. Installs ${PKG_NAME} as a devDependency with your package manager (npm, pnpm, yarn or bun)
  2. Plain Vite app: adds the Shield plugin to vite.config.*
     Next.js, Astro, Nuxt, CRA, React Router, Remix and others: appends Shield to the "build" script
  3. After every production build: strip source maps, (optionally) obfuscate, then inspect

Options:
  --obfuscate       Also obfuscate shipped JS in place after the build (smoke test the app after)
  --no-obfuscate    Turn obfuscation back off (default)
  --no-fail         Do not fail the build on high/critical inspect findings
  --dir <path>      Client build output folder (required when it cannot be detected)
  --cwd <path>      Run in this app folder (use for monorepos, e.g. apps/web)
  --no-install      Do not install the package (wiring only)
  --remove          Take Shield's wiring back out (prints the uninstall command)
  --dry-run         Print the plan; write nothing
`;
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function detectPackageManager(cwd, pkgJson) {
  const field = pkgJson && typeof pkgJson.packageManager === 'string' ? pkgJson.packageManager.split('@')[0] : null;
  if (field && ['npm', 'pnpm', 'yarn', 'bun'].includes(field)) return field;
  let dir = cwd;
  for (let i = 0; i < 6; i++) {
    if (fs.existsSync(path.join(dir, 'pnpm-lock.yaml'))) return 'pnpm';
    if (fs.existsSync(path.join(dir, 'yarn.lock'))) return 'yarn';
    if (fs.existsSync(path.join(dir, 'bun.lockb')) || fs.existsSync(path.join(dir, 'bun.lock'))) return 'bun';
    if (fs.existsSync(path.join(dir, 'package-lock.json'))) return 'npm';
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return 'npm';
}

function installCommand(pm) {
  switch (pm) {
    case 'pnpm': return ['pnpm', ['add', '-D', INSTALL_SPEC]];
    case 'yarn': return ['yarn', ['add', '-D', INSTALL_SPEC]];
    case 'bun': return ['bun', ['add', '-d', INSTALL_SPEC]];
    default: return ['npm', ['install', '--save-dev', INSTALL_SPEC]];
  }
}

function removeCommand(pm) {
  if (pm === 'npm') return `npm uninstall ${PKG_NAME}`;
  return `${pm} remove ${PKG_NAME}`;
}

function isMonorepoRoot(cwd, pkgJson) {
  return Boolean(
    (pkgJson && pkgJson.workspaces)
    || fs.existsSync(path.join(cwd, 'pnpm-workspace.yaml'))
    || fs.existsSync(path.join(cwd, 'turbo.json'))
    || fs.existsSync(path.join(cwd, 'nx.json'))
    || fs.existsSync(path.join(cwd, 'lerna.json'))
  );
}

function findAppCandidates(cwd) {
  const out = [];
  for (const parent of ['apps', 'packages', 'sites', 'web']) {
    const base = path.join(cwd, parent);
    if (!fs.existsSync(base) || !fs.statSync(base).isDirectory()) continue;
    for (const name of fs.readdirSync(base)) {
      const p = path.join(base, name, 'package.json');
      if (!fs.existsSync(p)) continue;
      try {
        const j = readJson(p);
        const deps = { ...j.dependencies, ...j.devDependencies };
        if (deps.next || deps.vite || deps.astro || deps.nuxt || deps['react-scripts']) out.push(path.relative(cwd, path.dirname(p)));
      } catch { /* ignore */ }
    }
  }
  return out;
}

function detect(cwd, opts = {}) {
  const pkgPath = path.join(cwd, 'package.json');
  if (!fs.existsSync(pkgPath)) {
    throw new Error(`No package.json in ${cwd}. Run init from the web app folder (or pass --cwd <app folder>).`);
  }
  const pkgJson = readJson(pkgPath);
  const deps = { ...(pkgJson.dependencies || {}), ...(pkgJson.devDependencies || {}) };
  const pm = detectPackageManager(cwd, pkgJson);
  const typescript = fs.existsSync(path.join(cwd, 'tsconfig.json')) || Boolean(deps.typescript);
  const viteConfig = VITE_CONFIGS.find((f) => fs.existsSync(path.join(cwd, f))) || null;

  let framework = FRAMEWORKS.find((f) => deps[f.dep]) || null;
  let mode = null; // 'vite-plugin' | 'build-script'
  let outDir = opts.dir || null;

  if (framework && framework.id === 'next') {
    const cfg = NEXT_CONFIGS.find((f) => fs.existsSync(path.join(cwd, f)));
    const cfgText = cfg ? fs.readFileSync(path.join(cwd, cfg), 'utf8') : '';
    const distDir = (cfgText.match(/distDir\s*:\s*['"`]([^'"`]+)['"`]/) || [])[1] || '.next';
    const staticExport = /output\s*:\s*['"`]export['"`]/.test(cfgText);
    if (!outDir) outDir = staticExport ? 'out' : `${distDir}/static`;
    mode = 'build-script';
  } else if (framework) {
    if (!outDir) outDir = framework.outDir;
    mode = 'build-script';
  } else if (deps.vite && viteConfig) {
    framework = { id: 'vite', label: 'Vite' };
    mode = 'vite-plugin';
  } else if (deps.vite) {
    framework = { id: 'vite', label: 'Vite (no vite.config file)' };
    if (!outDir) outDir = 'dist';
    mode = 'build-script';
  } else if (outDir) {
    framework = { id: 'custom', label: 'Custom build' };
    mode = 'build-script';
  }

  return {
    cwd, pkgPath, pkgJson, deps, pm, typescript, viteConfig, framework, mode, outDir,
    monorepoRoot: isMonorepoRoot(cwd, pkgJson),
    installed: Boolean(deps[PKG_NAME]),
    buildScript: pkgJson.scripts && pkgJson.scripts.build,
  };
}

// ---------- build-script wiring ----------

function shellPath(p) {
  return /[\s"'$`]/.test(p) ? JSON.stringify(p) : p;
}

function scriptSegment(dir, { obfuscate, fail }) {
  const d = shellPath(dir);
  let s = ` && ${BIN} strip-maps ${d}`;
  if (obfuscate) s += ` && ${BIN} ${d} --in-place`;
  s += ` && ${BIN} inspect ${d}${fail ? ' --fail' : ''}`;
  return s;
}

const SEGMENT_RE = /\s*&&\s*blitzhash-shield\b[^&]*/g;

function unwireScript(script) {
  return script.replace(SEGMENT_RE, '').trimEnd();
}

function wireScript(script, dir, flags) {
  return unwireScript(script) + scriptSegment(dir, flags);
}

// ---------- vite.config wiring ----------

function pluginCall({ obfuscate, fail, dir }) {
  const parts = ['stripMaps: true', 'inspect: true', `failOnFindings: ${fail}`, `obfuscate: ${obfuscate}`];
  if (dir) parts.push(`dir: ${JSON.stringify(dir)}`);
  return `blitzhashShield({ ${parts.join(', ')} })`;
}

const VITE_IMPORT_LINE_RE = /^[ \t]*(?:import\s+blitzhashShield\s+from\s+['"]@blitzhash\/shield\/vite['"];?|const\s+blitzhashShield\s*=\s*require\(\s*['"]@blitzhash\/shield\/vite['"]\s*\);?)[ \t]*\r?\n?/m;
const VITE_CALL_RE = /,?[ \t]*\r?\n?[ \t]*blitzhashShield\(\s*(?:\{[^()]*\})?\s*\)/;

function unwireVite(text) {
  let out = text.replace(VITE_IMPORT_LINE_RE, '');
  out = out.replace(VITE_CALL_RE, '');
  // tidy "plugins: [ ," left behind when Shield was the first plugin
  out = out.replace(/(\bplugins\s*:\s*\[)\s*,\s*/, '$1');
  return out;
}

function findMatchingBracket(text, openIndex) {
  let depth = 0;
  let quote = null;
  for (let i = openIndex; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === '\\') { i++; continue; }
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
    if (c === '/' && text[i + 1] === '/') { const nl = text.indexOf('\n', i); i = nl === -1 ? text.length : nl; continue; }
    if (c === '/' && text[i + 1] === '*') { const end = text.indexOf('*/', i + 2); i = end === -1 ? text.length : end + 1; continue; }
    if (c === '[') depth++;
    else if (c === ']') { depth--; if (depth === 0) return i; }
  }
  return -1;
}

function wireVite(text, flags, isCjs) {
  let src = unwireVite(text);
  const call = pluginCall(flags);

  // 1. plugin call
  const m = /\bplugins\s*:\s*\[/.exec(src);
  if (m) {
    const open = m.index + m[0].length - 1;
    const close = findMatchingBracket(src, open);
    if (close === -1) return null;
    const inner = src.slice(open + 1, close);
    if (!inner.trim()) {
      src = `${src.slice(0, open + 1)}${call}${src.slice(close)}`;
    } else {
      const trimmed = inner.replace(/\s+$/, '');
      const trailingWs = inner.slice(trimmed.length);
      const needsComma = !trimmed.endsWith(',');
      const multiline = inner.includes('\n');
      const indent = multiline ? (trimmed.match(/\n([ \t]*)\S[^\n]*$/) || [, '    '])[1] : '';
      const sep = multiline ? `${needsComma ? ',' : ''}\n${indent}` : `${needsComma ? ',' : ''} `;
      src = `${src.slice(0, open + 1)}${trimmed}${sep}${call}${multiline && !needsComma ? ',' : ''}${trailingWs}${src.slice(close)}`;
    }
  } else {
    const obj = /(defineConfig\(\s*\{|export\s+default\s+\{|module\.exports\s*=\s*\{)/.exec(src);
    if (!obj) return null;
    const at = obj.index + obj[0].length;
    src = `${src.slice(0, at)}\n  plugins: [${call}],${src.slice(at)}`;
  }

  // 2. import / require
  let line = isCjs
    ? `const blitzhashShield = require('${VITE_IMPORT}');\n`
    : `import blitzhashShield from '${VITE_IMPORT}';\n`;
  const re = isCjs
    ? /^(?:const|let|var)\s+[^\n]*=\s*require\([^)]*\);?[ \t]*$/gm
    : /^import\s(?:[^;'"]|'[^']*'|"[^"]*")*?\s*from\s*['"][^'"]+['"];?[ \t]*$|^import\s+['"][^'"]+['"];?[ \t]*$/gm;
  let last = -1;
  let lastText = '';
  let r;
  while ((r = re.exec(src))) { last = r.index + r[0].length; lastText = r[0]; }
  const semi = last === -1 ? /;\s*$/m.test(src) : /;\s*$/.test(lastText);
  if (!semi) line = line.replace(/;\n$/, '\n');
  if (last === -1) {
    src = line + src;
  } else {
    const nl = src.indexOf('\n', last);
    const at = nl === -1 ? src.length : nl + 1;
    src = `${src.slice(0, at)}${nl === -1 ? '\n' : ''}${line}${src.slice(at)}`;
  }
  return src;
}

function isCjsConfig(file, text, pkgJson) {
  if (file.endsWith('.cjs') || file.endsWith('.cts')) return true;
  if (file.endsWith('.mjs') || file.endsWith('.mts') || file.endsWith('.ts')) return false;
  if (/^\s*import\s/m.test(text) || /export\s+default/.test(text)) return false;
  return /module\.exports|require\(/.test(text) || pkgJson.type !== 'module';
}

// ---------- runner ----------

function runInit(argv, io = {}) {
  const log = io.log || console.log;
  const err = io.err || console.error;
  const opts = parseInitArgs(argv);
  if (opts.help) { log(initHelp()); return 0; }
  if (opts.bad) { err(opts.bad); err(initHelp()); return 2; }

  let info;
  try {
    info = detect(opts.cwd, opts);
  } catch (e) {
    err(`blitzhash-shield init: ${e.message}`);
    return 1;
  }

  const flags = { obfuscate: opts.obfuscate, fail: opts.fail, dir: opts.dir };
  const plan = [];
  log(`BlitzHash Shield init${opts.dryRun ? ' (dry run, nothing is written)' : ''}`);
  log(`  project          ${info.cwd}`);
  log(`  package manager  ${info.pm}`);
  log(`  language         ${info.typescript ? 'TypeScript' : 'JavaScript'}`);
  log(`  framework        ${info.framework ? info.framework.label : 'not detected'}`);

  if (!info.framework || !info.mode) {
    if (info.monorepoRoot) {
      const c = findAppCandidates(info.cwd);
      err('\nThis looks like a monorepo root. Run init inside the web app package:');
      err(c.length ? c.map((d) => `  npx -y ${INSTALL_SPEC} init --cwd ${d}`).join('\n') : `  npx -y ${INSTALL_SPEC} init --cwd <app folder>`);
    } else {
      err('\nCould not detect a supported frontend build. Pass the client build output folder:');
      err(`  npx -y ${INSTALL_SPEC} init --dir <client output folder, e.g. dist>`);
    }
    return 1;
  }
  if (info.mode === 'build-script' && !info.outDir) {
    err(`\n${info.framework.label}: the client output folder depends on your adapter/config. Re-run with --dir, for example:`);
    err(`  npx -y ${INSTALL_SPEC} init --dir build   # check where your built client .js files land`);
    return 1;
  }
  if (info.mode === 'build-script' && !info.buildScript && !opts.remove) {
    err('\nNo "build" script in package.json. Add your production build command as "build" first, then re-run init.');
    return 1;
  }
  log(`  wiring           ${info.mode === 'vite-plugin' ? `Vite plugin in ${info.viteConfig}` : `"build" script, output folder ${info.outDir}`}`);
  log(`  obfuscation      ${opts.obfuscate ? 'on' : 'off'}${opts.remove ? ' (removing)' : ''}`);
  log('');

  // 1. install
  if (!opts.remove && opts.install && !info.installed) {
    const [cmd, args] = installCommand(info.pm);
    plan.push(`install: ${cmd} ${args.join(' ')}`);
    log(`> ${cmd} ${args.join(' ')}`);
    if (!opts.dryRun) {
      const res = spawnSync(cmd, args, { cwd: info.cwd, stdio: 'inherit', shell: process.platform === 'win32' });
      if (res.status !== 0) {
        err(`\nInstall failed (exit ${res.status}). Fix the install error above, then re-run init. Nothing else was changed.`);
        return 1;
      }
      info.pkgJson = readJson(info.pkgPath);
    }
  } else if (!opts.remove) {
    log(`  ${PKG_NAME} is already installed${opts.install ? '' : ' or --no-install was given'}; skipping install`);
  }

  // 2. wiring
  const changed = [];
  if (info.mode === 'build-script' || opts.remove) {
    const pj = info.pkgJson;
    const before = pj.scripts && pj.scripts.build;
    if (before) {
      const after = opts.remove ? unwireScript(before) : wireScript(before, info.outDir, flags);
      if (after !== before) {
        pj.scripts.build = after;
        changed.push({ file: 'package.json', detail: `scripts.build\n    before: ${before}\n    after:  ${after}` });
        if (!opts.dryRun) {
          const raw = fs.readFileSync(info.pkgPath, 'utf8');
          const indent = (raw.match(/^[ \t]+(?=")/m) || ['  '])[0];
          fs.writeFileSync(info.pkgPath, `${JSON.stringify(pj, null, indent)}${raw.endsWith('\n') ? '\n' : ''}`);
        }
      }
    }
  }
  if (info.viteConfig && (info.mode === 'vite-plugin' || opts.remove)) {
    const file = path.join(info.cwd, info.viteConfig);
    const text = fs.readFileSync(file, 'utf8');
    const next = opts.remove ? unwireVite(text) : wireVite(text, flags, isCjsConfig(info.viteConfig, text, info.pkgJson));
    if (next === null) {
      err(`\nCould not find a plugins array or config object in ${info.viteConfig}. Add this by hand:`);
      err(`  import blitzhashShield from '${VITE_IMPORT}';`);
      err(`  // in defineConfig({ plugins: [ ...existing, ${pluginCall(flags)} ] })`);
      return 1;
    }
    if (next !== text) {
      changed.push({ file: info.viteConfig, detail: opts.remove ? 'removed the Shield import and plugin call' : `added: import blitzhashShield from '${VITE_IMPORT}' and ${pluginCall(flags)}` });
      if (!opts.dryRun) fs.writeFileSync(file, next);
    }
  }

  if (!changed.length) log('No file changes needed: Shield wiring is already up to date.');
  for (const c of changed) log(`${opts.dryRun ? 'would edit' : 'edited'} ${c.file}: ${c.detail}`);

  log('');
  if (opts.remove) {
    log('Shield wiring removed. To uninstall the package as well, run:');
    log(`  ${removeCommand(info.pm)}`);
    return 0;
  }
  const run = info.pm === 'npm' ? 'npm run build' : `${info.pm} run build`;
  log('Next steps (do all of them):');
  log(`  1. ${run}`);
  log('     expect: the normal build output, then "BlitzHash Shield inspect" with "findings  0" (or only medium/low), exit code 0');
  log(`  2. confirm no source maps ship: find ${info.mode === 'vite-plugin' ? '<vite outDir, usually dist>' : info.outDir} -name "*.map"   (expect no output)`);
  if (opts.obfuscate) log('  3. start the production server/preview and click through the main pages; if anything breaks, re-run init with --no-obfuscate');
  else log('  3. optional: re-run init with --obfuscate, rebuild, then smoke test the production preview');
  log(`  undo: npx ${BIN} init --remove && ${removeCommand(info.pm)}`);
  return 0;
}

module.exports = {
  runInit,
  parseInitArgs,
  detect,
  wireScript,
  unwireScript,
  wireVite,
  unwireVite,
  scriptSegment,
  pluginCall,
  INSTALL_SPEC,
};
