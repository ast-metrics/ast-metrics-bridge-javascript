'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const { BinaryProvider, MINIMUM_SIZE } = require('../lib/binary');
const { Platform } = require('../lib/platform');
const { PINNED_VERSION } = require('../lib/version');

const LINUX = new Platform('linux', 'x64');

function workspace() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ast-metrics-bridge-'));
}

function provider(env, platform) {
  return new BinaryProvider(platform || LINUX, env, null);
}

function serve(body) {
  const server = http.createServer((request, response) => {
    response.writeHead(200, { 'Content-Length': Buffer.byteLength(body) });
    response.end(body);
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({
      server,
      url: 'http://127.0.0.1:' + server.address().port + '/ast-metrics',
    }));
  });
}

test('downloads from the release matching the pinned version', () => {
  assert.strictEqual(
    provider({}).downloadUrl(PINNED_VERSION),
    'https://github.com/ast-metrics/ast-metrics/releases/download/' + PINNED_VERSION + '/ast-metrics_Linux_x86_64'
  );
});

test('pins a version, unless one is asked for explicitly', async () => {
  assert.strictEqual(await provider({}).version(), PINNED_VERSION);
  assert.strictEqual(await provider({ AST_METRICS_VERSION: 'v9.9.9' }).version(), 'v9.9.9');
});

test('caches per version, so switching version does not overwrite the other binary', () => {
  const directory = workspace();
  const first = provider({ AST_METRICS_CACHE_DIR: directory }).cachedPath('v1.0.0');
  const second = provider({ AST_METRICS_CACHE_DIR: directory }).cachedPath('v2.0.0');

  assert.notStrictEqual(first, second);
  assert.strictEqual(first, path.join(directory, 'v1.0.0', 'ast-metrics_Linux_x86_64'));
  assert.ok(fs.existsSync(path.dirname(first)));
  assert.ok(fs.existsSync(path.dirname(second)));
});

test('honours the usual cache locations, in order', () => {
  assert.strictEqual(
    provider({ AST_METRICS_CACHE_DIR: '/explicit', XDG_CACHE_HOME: '/xdg', HOME: '/home/user' }).cacheDirectory(),
    '/explicit'
  );
  assert.strictEqual(
    provider({ XDG_CACHE_HOME: '/xdg', HOME: '/home/user' }).cacheDirectory(),
    path.join('/xdg', 'ast-metrics')
  );
  assert.strictEqual(
    provider({ HOME: '/home/user' }).cacheDirectory(),
    path.join('/home/user', '.cache', 'ast-metrics')
  );
  assert.ok(provider({}).cacheDirectory().length > 0);
});

test('reuses a binary already in the cache, without downloading anything', async () => {
  const directory = workspace();
  const cached = path.join(directory, PINNED_VERSION, 'ast-metrics_' + Platform.current().os + '_' + Platform.current().architecture + (process.platform === 'win32' ? '.exe' : ''));

  fs.mkdirSync(path.dirname(cached), { recursive: true });
  fs.writeFileSync(cached, '#!/bin/sh\n', { mode: 0o755 });

  const resolved = await new BinaryProvider(Platform.current(), { AST_METRICS_CACHE_DIR: directory }, null).resolve();

  assert.strictEqual(resolved, cached);
});

test('uses AST_METRICS_BINARY as is', async () => {
  const directory = workspace();
  const binary = path.join(directory, 'ast-metrics');
  fs.writeFileSync(binary, '#!/bin/sh\n', { mode: 0o755 });

  assert.strictEqual(await provider({ AST_METRICS_BINARY: binary }).resolve(), binary);
});

test('says what is wrong when AST_METRICS_BINARY points nowhere', async () => {
  await assert.rejects(
    () => provider({ AST_METRICS_BINARY: path.join(workspace(), 'nope') }).resolve(),
    /which does not exist/
  );
});

test('says what is wrong when AST_METRICS_BINARY is not executable', { skip: process.platform === 'win32' }, async () => {
  const binary = path.join(workspace(), 'ast-metrics');
  fs.writeFileSync(binary, 'not executable', { mode: 0o644 });

  await assert.rejects(() => provider({ AST_METRICS_BINARY: binary }).resolve(), /chmod \+x/);
});

test('installs a downloaded binary, executable and atomically', async () => {
  const { server, url } = await serve('x'.repeat(MINIMUM_SIZE + 1));
  const destination = path.join(workspace(), 'ast-metrics_Linux_x86_64');

  try {
    await provider({}).download(url, destination, 'v0.0.0-test');
  } finally {
    server.close();
  }

  assert.ok(fs.existsSync(destination));
  assert.strictEqual(fs.readdirSync(path.dirname(destination)).length, 1, 'the temporary file is gone');

  if (process.platform !== 'win32') {
    assert.strictEqual(fs.statSync(destination).mode & 0o777, 0o755);
  }
});

test('refuses a truncated download rather than caching a broken binary', async () => {
  const { server, url } = await serve('404: Not Found');
  const destination = path.join(workspace(), 'ast-metrics_Linux_x86_64');

  try {
    await assert.rejects(
      () => provider({}).download(url, destination, 'v0.0.0-test'),
      /which is not a valid binary/
    );
  } finally {
    server.close();
  }

  assert.ok(!fs.existsSync(destination));
  assert.deepStrictEqual(fs.readdirSync(path.dirname(destination)), [], 'nothing is left behind');
});
