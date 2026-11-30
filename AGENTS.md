# AGENTS.md — BlitzHash Shield

Instructions for AI coding agents (Cursor, Claude Code, Codex, Copilot, Windsurf, Gemini, Qoder and others).

**Which case are you in?**

- **You were given this repo's link and asked to add it to a project** → follow [Integrate Shield into a host project](#integrate-shield-into-a-host-project) below, every step, in order.
- **You are working on this repo's own code** → skip to [Working on this repo](#working-on-this-repo).

---

## Integrate Shield into a host project

**Do not stop after installing the package.** Installing does nothing on its own. The job is done only when the host's production build strips source maps and runs the Shield inspect report (and, if chosen, obfuscates), the build still passes, and the app still works. Finish every step and the [Definition of done](#definition-of-done).

What Shield does in the host: after each production build it (1) deletes `.map` files and `sourceMappingURL` comments from the shipped client folder, (2) optionally obfuscates the shipped `.js` files in place and plants anti-LLM decoy strings, and (3) prints a read-only inspect report and fails the build on high/critical findings (source maps or secret-shaped strings in client files). It never touches source files, server code, or env files. It raises the cost of copying client JS; it is not a security boundary and does not hide secrets.

Requirements: Node.js 18+, a project with a `package.json` and a production build command.

### Step 0 — Ground rules (no regressions)

1. Work on a clean tree. Run `git status`. If there are uncommitted changes that are not yours, stop and ask the user, or work on a new branch (`git checkout -b add-blitzhash-shield`).
2. Change only what this procedure lists: one devDependency, the lockfile, and either `vite.config.*` (plain Vite) or the `"build"` script in `package.json` (everything else). Do not reformat files, upgrade other packages, or touch unrelated code.
3. Never commit secrets. Shield needs no API key, account, or env var.
4. Shield only runs during the **production build**. `dev` / `next dev` / `vite` dev server behaviour must stay exactly the same.
5. Every change is reversible with one command (see [Rollback](#rollback)).

### Step 1 — Detect the host project

Run these from the repo root and note the answers:

```bash
cat package.json                                  # scripts.build, dependencies, "workspaces"
ls pnpm-lock.yaml yarn.lock bun.lock bun.lockb package-lock.json 2>/dev/null   # package manager
ls vite.config.* next.config.* astro.config.* nuxt.config.* svelte.config.* angular.json tsconfig.json 2>/dev/null
ls pnpm-workspace.yaml turbo.json nx.json apps packages 2>/dev/null           # monorepo?
```

- **Package manager**: `pnpm-lock.yaml` → pnpm, `yarn.lock` → yarn, `bun.lock(b)` → bun, otherwise npm. Use the same one throughout. Below, `<pm> run build` means `npm run build`, `pnpm run build`, `yarn build` or `bun run build`.
- **Monorepo**: if the root has `workspaces`, `pnpm-workspace.yaml`, `turbo.json` or `nx.json`, find the web app package (usually `apps/web` or similar) and do every step inside that folder (or pass `--cwd apps/web` to init).
- **Framework → where the client build lands** (init detects this; this table is for checking):

| Host | Wiring init uses | Client output folder |
|---|---|---|
| Plain Vite (React, Vue, Svelte, Solid, vanilla) | Vite plugin in `vite.config.*` | Vite `build.outDir` (default `dist`) |
| Next.js | `"build"` script | `.next/static` (or `out` with `output: 'export'`, or `<distDir>/static`) |
| Astro | `"build"` script | `dist` |
| Nuxt / SolidStart | `"build"` script | `.output/public` |
| React Router 7 framework / Remix (Vite) | `"build"` script | `build/client` |
| Create React App | `"build"` script | `build` |
| Vue CLI / Parcel | `"build"` script | `dist` |
| SvelteKit, Angular, TanStack Start, anything else | `"build"` script | depends on adapter/config: build once, find the folder with the shipped `.js` files, pass `--dir <folder>` |

### Step 2 — Record the baseline (before any change)

Run the host's own checks that exist in `package.json` and record pass/fail for each. Skip ones that do not exist; do not add new ones.

```bash
<pm> run build          # must pass before you start; if it already fails, stop and tell the user
<pm> run lint           # if present
<pm> run typecheck      # or: npx tsc --noEmit, if the project is TypeScript and has no typecheck script
<pm> test               # if present
```

### Step 3 — Install and wire Shield (one command)

Run from the app folder (the one with the web app's `package.json`):

```bash
npx -y github:blitzhash360-web/BlitzHash-shield#v2.1.0 init
```

Useful flags (combine as needed):

- `--obfuscate` — also obfuscate the shipped JS. **Use it if the user asked for obfuscation or "full protection".** Then Step 5's smoke test is mandatory.
- `--dir <folder>` — client output folder, required when the table above says "depends".
- `--cwd <folder>` — monorepo app folder.
- `--no-fail` — report findings but do not fail the build (only if the user accepts that).
- `--dry-run` — show the plan and write nothing.

What init does (idempotent; re-running replaces Shield's own wiring and nothing else):

1. Installs `@blitzhash/shield` as a devDependency with the detected package manager, from `github:blitzhash360-web/BlitzHash-shield#v2.1.0` (the package is not on the npm registry yet).
2. Plain Vite: adds `import blitzhashShield from '@blitzhash/shield/vite'` and `blitzhashShield({ stripMaps: true, inspect: true, failOnFindings: true, obfuscate: false })` to the `plugins` array. Everything else: appends Shield commands to the `"build"` script, e.g. for Next.js:
   `"build": "next build && blitzhash-shield strip-maps .next/static && blitzhash-shield inspect .next/static --fail"`
3. Prints the exact changes and the next steps.

If init exits non-zero, read its message: it tells you the missing piece (`--dir`, `--cwd`, a missing `"build"` script, or a config it could not edit). Fix that and re-run; init never leaves a half-edited file.

<details>
<summary>Manual wiring (only if init cannot be used)</summary>

Install: `npm install --save-dev github:blitzhash360-web/BlitzHash-shield#v2.1.0` (pnpm: `pnpm add -D …`, yarn: `yarn add -D …`, bun: `bun add -d …`).

Vite (`vite.config.ts` / `.js` / `.mjs`; types ship with the package):

```ts
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import blitzhashShield from '@blitzhash/shield/vite'

export default defineConfig({
  plugins: [
    react(),
    blitzhashShield({ stripMaps: true, inspect: true, failOnFindings: true, obfuscate: false }),
  ],
})
```

CommonJS config: `const blitzhashShield = require('@blitzhash/shield/vite');`

Any other framework — append to the existing `"build"` script (keep the original command first; replace `<dir>` with the client output folder):

```json
"build": "<existing build command> && blitzhash-shield strip-maps <dir> && blitzhash-shield inspect <dir> --fail"
```

With obfuscation: insert `&& blitzhash-shield <dir> --in-place` between `strip-maps` and `inspect`.

Do not use a `postbuild` script: pnpm and Yarn 2+ do not run `pre`/`post` scripts by default.
</details>

### Step 4 — Build and read the result

```bash
<pm> run build
```

Expected: the normal build output, then a block that starts with `BlitzHash Shield inspect` and shows `findings  0` (medium/low findings are allowed), and exit code 0. With obfuscation on you also see `[blitzhash-shield] obfuscated JS in …` (Vite) or a `BlitzHash Shield` obfuscation summary (script wiring).

```bash
find <client output folder> -name "*.map"        # expect: no output
grep -rl "sourceMappingURL" <client output folder> --include=*.js   # expect: no output
grep -rlc "ACCESS_RESTRICTED_DENIED" <client output folder> --include=*.js   # only with --obfuscate: expect matches
```

If the build now fails with `high or critical inspect finding(s)`: the inspect report names the file and the kind of secret (never the value). That is a real leak in the shipped client code, not a Shield bug. Do not delete the check to make it pass. Tell the user which file and key type, recommend moving the value to server-side code and rotating it, and only use `--no-fail` if the user explicitly accepts shipping as-is.

### Step 5 — Smoke test the production app

Start the production server, not the dev server: `<pm> run preview` (Vite), `<pm> run start` / `npx next start` (Next.js), or serve the output folder (`npx serve <dir>`). Open the main page(s), click at least one interactive element, and check the browser console for errors. Compare with the baseline.

- Without obfuscation the bundle content is unchanged apart from removed map comments, so behaviour must be identical.
- With obfuscation: if any page breaks, re-run `init --no-obfuscate`, rebuild, confirm it works again, and tell the user obfuscation is off for this app.

### Step 6 — Re-run the baseline checks

Run the same commands as Step 2. Every check that passed before must still pass. The dev server (`<pm> run dev`) must start as before.

### Step 7 — Report to the user

Say what changed (files and the exact build script or plugin line), whether obfuscation is on, the inspect result, the smoke-test result, and the one-line undo. Mention honestly: Shield makes shipped JS harder to read and strips maps; it does not hide secrets in client code, and a determined human can still reverse it.

### Definition of done

- [ ] `@blitzhash/shield` is in `devDependencies` and the lockfile is updated (same package manager as before)
- [ ] Shield is wired: plugin in `vite.config.*` **or** Shield commands at the end of the `"build"` script
- [ ] `<pm> run build` exits 0 and prints `BlitzHash Shield inspect`
- [ ] No `.map` files and no `sourceMappingURL` comments in the client output folder
- [ ] If obfuscation is on: shipped `.js` contains `ACCESS_RESTRICTED_DENIED` and the production app passes the smoke test
- [ ] All baseline checks (build, lint, typecheck, tests) that passed before still pass; dev server unchanged
- [ ] No unrelated files changed (`git diff --stat` shows only package.json, the lockfile, and possibly `vite.config.*`)
- [ ] User told what changed, the result, and how to undo

### Troubleshooting

| Symptom | Fix |
|---|---|
| `Could not find a declaration file for module '@blitzhash/shield/vite'` | You installed an old version. Re-run init (it installs `#v2.1.0`, which ships types). |
| `blitzhash-shield: command not found` during build | The devDependency did not install. Run init again without `--no-install`, or install manually (Step 3, manual wiring). |
| `No JavaScript files found in <dir>` | Wrong output folder. Build once, find the folder that holds the shipped `.js`, re-run `init --dir <folder>`. |
| Build fails with `high or critical inspect finding(s)` | A source map or secret-shaped string is in the client output. See Step 4. |
| App breaks only with obfuscation | `init --no-obfuscate`, rebuild. Report it to the user. |
| npm install from GitHub fails (network / auth prompts) | `git` must reach github.com over HTTPS. Retry; or `npm install --save-dev https://codeload.github.com/blitzhash360-web/BlitzHash-shield/tar.gz/refs/tags/v2.1.0`. |
| init says "monorepo root" | Re-run with `--cwd <app folder>` as printed. |

### Rollback

```bash
npx blitzhash-shield init --remove     # removes the plugin / build-script wiring, nothing else
npm uninstall @blitzhash/shield        # or: pnpm remove / yarn remove / bun remove
```

Or simply `git checkout -- package.json <lockfile> vite.config.*` if the change is not committed.

### Other ways to use Shield (no wiring)

```bash
npx -y github:blitzhash360-web/BlitzHash-shield inspect dist            # read-only report
npx -y github:blitzhash360-web/BlitzHash-shield strip-maps dist --dry-run
npx -y github:blitzhash360-web/BlitzHash-shield dist --in-place         # obfuscate a built folder once
npx -y github:blitzhash360-web/BlitzHash-shield demo                    # sample, temp folder only
```

---

## Working on this repo

- Code: `src/` (CommonJS, Node 18+), CLI entry `bin/shield.js` → `src/cli.js`, `init` in `src/init.js`, Vite plugin `plugins/vite.js`, types `src/index.d.ts` and `plugins/vite.d.ts`.
- Test: `npm ci && npm test && node bin/shield.js demo` (CI runs these on Node 18, 20, 22). Add a test for every behaviour change.
- When you bump `version` in `package.json`, update the `#vX.Y.Z` install tag in README.md, AGENTS.md and llms.txt, and create the matching git tag after merge (init installs that tag).
- Keep claims honest: no "unbreakable", no promises that obfuscation hides secrets.
