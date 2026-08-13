'use strict';

const test = require('node:test');
const assert = require('node:assert');

const { Platform } = require('../lib/platform');

test('maps the Node platform names to the ones used by the release assets', () => {
  assert.strictEqual(new Platform('linux', 'x64').assetName(), 'ast-metrics_Linux_x86_64');
  assert.strictEqual(new Platform('linux', 'arm64').assetName(), 'ast-metrics_Linux_arm64');
  assert.strictEqual(new Platform('darwin', 'x64').assetName(), 'ast-metrics_Darwin_x86_64');
  assert.strictEqual(new Platform('darwin', 'arm64').assetName(), 'ast-metrics_Darwin_arm64');
});

test('asks for an .exe on Windows', () => {
  const platform = new Platform('win32', 'x64');

  assert.ok(platform.isWindows());
  assert.strictEqual(platform.assetName(), 'ast-metrics_Windows_x86_64.exe');
});

test('refuses platforms without a published binary, and says how to work around it', () => {
  const platform = new Platform('win32', 'arm64');

  assert.ok(!platform.isSupported());
  assert.throws(() => platform.assetName(), /No AST Metrics binary is published for Windows \/ arm64/);
  assert.throws(() => platform.assetName(), /AST_METRICS_BINARY/);
});

test('reports unknown platforms as they were given, rather than guessing', () => {
  const platform = new Platform('aix', 'ppc64');

  assert.strictEqual(platform.os, 'aix');
  assert.strictEqual(platform.architecture, 'ppc64');
  assert.ok(!platform.isSupported());
});

test('the current platform is one we publish for', () => {
  assert.ok(Platform.current().isSupported());
});
