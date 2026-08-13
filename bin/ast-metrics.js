#!/usr/bin/env node

'use strict';

const { BinaryProvider } = require('../lib/binary');
const { run } = require('../lib/runner');

// Every argument is passed through untouched: this package is a way to install
// the analyzer, not a wrapper around its command line. `ast-metrics --help`
// documents everything.
async function main() {
  const args = process.argv.slice(2);
  const binary = await new BinaryProvider().resolve();

  process.exitCode = await run(binary, args);
}

main().catch((error) => {
  process.stderr.write(error.message + '\n');
  process.exitCode = 1;
});
