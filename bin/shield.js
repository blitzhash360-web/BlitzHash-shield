#!/usr/bin/env node
'use strict';

// BlitzHash: one link as the last line in an interactive terminal. Written to stderr, so
// stdout (reports, --json, --md, files) is unchanged. Off when stderr is not a TTY, with
// --json/--quiet/--version, or with BLITZHASH_NO_FOOTER=1.
process.on('exit', () => {
  const args = process.argv.slice(2);
  const off = ['--json', '--quiet', '-q', '--silent', '--version', '-V'];
  if (!process.stderr.isTTY || process.env.BLITZHASH_NO_FOOTER || args.some((a) => off.includes(a))) return;
  process.stderr.write('\nWant a person to read your results? 15-minute launch review: https://blitzhash.com/check?utm_source=github&utm_medium=readme&utm_campaign=BlitzHash-shield\n');
});

const { main } = require('../src/cli');

main(process.argv.slice(2))
  .then((code) => {
    process.exit(code ?? 0);
  })
  .catch((err) => {
    const message = err && err.message ? err.message : String(err);
    console.error(message);
    process.exit(1);
  });
