'use strict';

const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const net = require('net');
const tls = require('tls');
const { URL } = require('url');

const { readText, proxyUrl, bypassesProxy } = require('../lib/download');

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve('http://127.0.0.1:' + server.address().port)));
}

test('reads a body, following redirects', async () => {
  const server = http.createServer((request, response) => {
    if (request.url === '/redirect') {
      response.writeHead(302, { Location: '/final' });
      response.end();
      return;
    }

    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end('{"tag_name":"v1.2.3"}');
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;

  try {
    assert.strictEqual(JSON.parse(await readText(base + '/redirect', {})).tag_name, 'v1.2.3');
  } finally {
    server.close();
  }
});

test('turns an HTTP error into a message that names the URL', async () => {
  const server = http.createServer((request, response) => {
    response.writeHead(404);
    response.end();
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + server.address().port + '/missing';

  try {
    await assert.rejects(() => readText(url, {}), /responded with HTTP 404/);
  } finally {
    server.close();
  }
});

test('reads the proxy from the environment, uppercase or lowercase', () => {
  const target = new URL('https://github.com/ast-metrics/ast-metrics');

  assert.strictEqual(proxyUrl(target, {}), null);
  assert.strictEqual(proxyUrl(target, { HTTPS_PROXY: 'http://proxy:3128' }).port, '3128');
  assert.strictEqual(proxyUrl(target, { https_proxy: 'http://proxy:3128' }).hostname, 'proxy');
  assert.strictEqual(proxyUrl(target, { HTTP_PROXY: 'http://proxy:3128' }).hostname, 'proxy');
  assert.strictEqual(proxyUrl(target, { HTTPS_PROXY: 'not a url' }), null);
});

test('leaves the proxy out for hosts listed in NO_PROXY', () => {
  const target = new URL('https://github.com/ast-metrics/ast-metrics');

  assert.strictEqual(proxyUrl(target, { HTTPS_PROXY: 'http://proxy:3128', NO_PROXY: 'github.com' }), null);
  assert.strictEqual(proxyUrl(target, { HTTPS_PROXY: 'http://proxy:3128', no_proxy: '*' }), null);
  assert.notStrictEqual(proxyUrl(target, { HTTPS_PROXY: 'http://proxy:3128', NO_PROXY: 'example.com' }), null);
});

// Inside the tunnel, the request has to look exactly like a direct one: the
// real host, the real path, and a Host header naming the origin rather than the
// proxy. Handing the tunnelled socket to `https.request` without repeating the
// host is what produced a bare 400 from GitHub, which is the bug this test
// exists for. Here the tunnel carries plain HTTP, so that no certificate is
// needed: `tls.connect` is replaced by a pass-through for the duration.
test('reaches an https host through a CONNECT proxy, on the tunnelled socket', async () => {
  const received = [];
  const origin = http.createServer((request, response) => {
    received.push({ host: request.headers.host, url: request.url, agent: request.headers['user-agent'] });
    response.writeHead(200);
    response.end('through the tunnel');
  });
  const requested = [];
  const proxy = http.createServer((request, response) => {
    response.writeHead(400);
    response.end('this proxy only speaks CONNECT');
  });

  proxy.on('connect', (request, clientSocket) => {
    requested.push({ target: request.url, authorization: request.headers['proxy-authorization'] });

    const upstream = net.connect(origin.address().port, '127.0.0.1', () => {
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      upstream.pipe(clientSocket);
      clientSocket.pipe(upstream);
    });

    upstream.on('error', () => clientSocket.destroy());
    clientSocket.on('error', () => upstream.destroy());
  });

  await listen(origin);
  const proxyAddress = await listen(proxy);
  const handshake = tls.connect;
  const handshakes = [];
  tls.connect = (options) => {
    handshakes.push(options);
    return options.socket;
  };

  try {
    const body = await readText('https://example.invalid/asset', {
      HTTPS_PROXY: proxyAddress.replace('http://', 'http://bob:s3cret@'),
    });

    assert.strictEqual(body, 'through the tunnel');
  } finally {
    tls.connect = handshake;
    origin.close();
    proxy.close();
  }

  assert.strictEqual(requested.length, 1);
  assert.strictEqual(requested[0].target, 'example.invalid:443');
  assert.strictEqual(handshakes.length, 1, 'the request is wrapped in TLS');
  assert.strictEqual(handshakes[0].servername, 'example.invalid');
  assert.ok(handshakes[0].socket, 'TLS runs on the socket the proxy returned');
  assert.deepStrictEqual(received, [{
    host: 'example.invalid',
    url: '/asset',
    agent: 'ast-metrics/ast-metrics (npm bridge)',
  }], 'inside the tunnel, the request names the origin and not the proxy');
  assert.strictEqual(
    requested[0].authorization,
    'Basic ' + Buffer.from('bob:s3cret').toString('base64'),
    'the credentials in the proxy URL are sent'
  );
});

test('reports a proxy that refuses the tunnel', async () => {
  const proxy = http.createServer();
  proxy.on('connect', (request, clientSocket) => {
    clientSocket.end('HTTP/1.1 407 Proxy Authentication Required\r\n\r\n');
  });
  const proxyAddress = await listen(proxy);

  try {
    await assert.rejects(
      () => readText('https://example.invalid/asset', { HTTPS_PROXY: proxyAddress }),
      /refused the tunnel \(HTTP 407\)/
    );
  } finally {
    proxy.close();
  }
});

test('asks an http proxy for an http host with an absolute URL', async () => {
  const seen = [];
  const proxy = http.createServer((request, response) => {
    seen.push(request.url);
    response.writeHead(200);
    response.end('from the proxy');
  });
  const proxyAddress = await listen(proxy);

  try {
    const body = await readText('http://example.invalid/asset', { HTTP_PROXY: proxyAddress });

    assert.strictEqual(body, 'from the proxy');
    assert.deepStrictEqual(seen, ['http://example.invalid/asset']);
  } finally {
    proxy.close();
  }
});

test('matches NO_PROXY entries on the host and its subdomains only', () => {
  assert.ok(bypassesProxy('github.com', 'github.com'));
  assert.ok(bypassesProxy('objects.githubusercontent.com', '.githubusercontent.com'));
  assert.ok(bypassesProxy('internal.corp', 'example.com, internal.corp'));
  assert.ok(!bypassesProxy('notgithub.com', 'github.com'));
  assert.ok(!bypassesProxy('github.com', ''));
});
