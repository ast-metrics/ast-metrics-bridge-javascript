#!/usr/bin/env node

'use strict';

// Warms the cache at install time, so the first `ast-metrics` run is not a
// surprise download. Purely an optimisation: the binary is fetched on demand
// anyway, so nothing here is allowed to fail an install. Set
// AST_METRICS_SKIP_DOWNLOAD=1 to skip it, for instance when the machine has no
// network access at install time.
const { BinaryProvider } = require('../lib/binary');

function skip(reason) {
  process.stderr.write('ast-metrics: ' + reason + '\n');
  process.exit(0);
}

if (process.env.AST_METRICS_SKIP_DOWNLOAD) {
  skip('AST_METRICS_SKIP_DOWNLOAD is set, the binary will be downloaded on first use.');
}

if (process.env.AST_METRICS_BINARY) {
  skip('using the binary from AST_METRICS_BINARY, nothing to download.');
}

new BinaryProvider().resolve().catch((error) => {
  process.stderr.write(
    'ast-metrics: could not download the analyzer now, it will be retried on first use.\n'
    + error.message + '\n'
  );
  process.exit(0);
});
