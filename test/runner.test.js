'use strict';

const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

const { run } = require('../lib/runner');

test('gives back the exit code of the analyzer', async () => {
  assert.strictEqual(await run(process.execPath, ['-e', 'process.exit(0)']), 0);
  assert.strictEqual(await run(process.execPath, ['-e', 'process.exit(3)']), 3);
});

test('passes the arguments through untouched', async () => {
  const code = await run(process.execPath, [
    '-e',
    'process.exit(process.argv.slice(1).join("|") === "--report-html=./report|src" ? 0 : 1)',
    '--',
    '--report-html=./report',
    'src',
  ]);

  assert.strictEqual(code, 0);
});

test('explains a missing binary instead of leaking an ENOENT', async () => {
  const missing = path.join(__dirname, 'does-not-exist');

  await assert.rejects(() => run(missing, []), /Could not start ".*does-not-exist": no such file\./);
});

test('explains a binary that is there but not executable', async () => {
  await assert.rejects(() => run(__dirname, []), /Could not start/);
});
