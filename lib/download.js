'use strict';

const http = require('http');
const https = require('https');
const tls = require('tls');
const { URL } = require('url');

const USER_AGENT = 'ast-metrics/ast-metrics (npm bridge)';
const TIMEOUT = 120000;
const MAX_REDIRECTS = 5;

// Node does not honour HTTP_PROXY on its own, unlike curl or PHP streams, and
// plenty of CI runners only reach GitHub through a proxy. The variables are
// read in both cases, lowercase last, as every other tool does.
function proxyUrl(target, env) {
  if (bypassesProxy(target.hostname, env.NO_PROXY || env.no_proxy || '')) {
    return null;
  }

  const configured = target.protocol === 'http:'
    ? (env.HTTP_PROXY || env.http_proxy)
    : (env.HTTPS_PROXY || env.https_proxy || env.HTTP_PROXY || env.http_proxy);

  if (!configured) {
    return null;
  }

  try {
    return new URL(configured);
  } catch (error) {
    return null;
  }
}

function bypassesProxy(hostname, noProxy) {
  return noProxy
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry !== '')
    .some((entry) => {
      if (entry === '*') {
        return true;
      }

      const suffix = entry.charAt(0) === '.' ? entry : '.' + entry;

      return hostname.toLowerCase() === entry.replace(/^\./, '') || hostname.toLowerCase().endsWith(suffix);
    });
}

// Resolves with the successful IncomingMessage, redirects already followed.
function open(url, env, redirects) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const proxy = proxyUrl(target, env);
    const headers = { 'User-Agent': USER_AGENT, Accept: '*/*' };

    const onResponse = (response) => {
      const status = response.statusCode;

      if (status >= 300 && status < 400 && response.headers.location) {
        response.resume();

        if (redirects >= MAX_REDIRECTS) {
          reject(new Error('Too many redirects while downloading from ' + url + '.'));
          return;
        }

        resolve(open(new URL(response.headers.location, target).toString(), env, redirects + 1));
        return;
      }

      if (status !== 200) {
        response.resume();
        reject(new Error(
          url + ' responded with HTTP ' + status + '.\n'
          + 'Check that this version exists, or pin another one with AST_METRICS_VERSION.'
        ));
        return;
      }

      resolve(response);
    };

    const fail = (error) => {
      reject(new Error(
        'Could not download from ' + url + ': ' + error.message + '.\n'
        + 'Check your network access and any proxy settings (HTTP_PROXY and HTTPS_PROXY are honoured).\n'
        + 'On an air-gapped machine, install the binary yourself and set AST_METRICS_BINARY=/path/to/ast-metrics.'
      ));
    };

    const watch = (request) => {
      request.setTimeout(TIMEOUT, () => {
        request.destroy(new Error('timed out after ' + (TIMEOUT / 1000) + ' seconds'));
      });
      request.on('error', fail);
    };

    if (proxy && target.protocol === 'https:') {
      tunnel(target, proxy, (error, socket) => {
        if (error) {
          fail(error);
          return;
        }

        // The TLS handshake happens inside the tunnel, on the socket the proxy
        // handed us. `createConnection` is the only way to say so: an `agent`,
        // even `false`, would open its own connection and ignore the tunnel.
        const request = https.request({
          host: target.hostname,
          port: target.port || 443,
          // Without it, the Host header would carry an explicit ":443" that a
          // direct request never sends.
          defaultPort: 443,
          path: target.pathname + target.search,
          headers,
          createConnection: () => tls.connect({ socket, servername: target.hostname }),
        }, onResponse);
        watch(request);
        request.end();
      });

      return;
    }

    if (proxy) {
      const request = http.request({
        host: proxy.hostname,
        port: proxy.port || 80,
        method: 'GET',
        path: target.toString(),
        headers: Object.assign({ Host: target.host }, headers, proxyAuthorization(proxy)),
      }, onResponse);
      watch(request);
      request.end();
      return;
    }

    const client = target.protocol === 'http:' ? http : https;
    const request = client.get(target, { headers }, onResponse);
    watch(request);
  });
}

// CONNECT tunnel, the only way to reach an https host through an http proxy.
function tunnel(target, proxy, callback) {
  const request = http.request({
    host: proxy.hostname,
    port: proxy.port || 80,
    method: 'CONNECT',
    path: target.hostname + ':' + (target.port || 443),
    headers: Object.assign({ Host: target.hostname }, proxyAuthorization(proxy)),
  });

  request.setTimeout(TIMEOUT, () => {
    request.destroy(new Error('the proxy ' + proxy.host + ' did not answer'));
  });
  request.on('error', callback);
  request.on('connect', (response, socket) => {
    if (response.statusCode !== 200) {
      socket.destroy();
      callback(new Error('the proxy ' + proxy.host + ' refused the tunnel (HTTP ' + response.statusCode + ')'));
      return;
    }

    callback(null, socket);
  });
  request.end();
}

function proxyAuthorization(proxy) {
  if (!proxy.username) {
    return {};
  }

  const credentials = decodeURIComponent(proxy.username) + ':' + decodeURIComponent(proxy.password || '');

  return { 'Proxy-Authorization': 'Basic ' + Buffer.from(credentials).toString('base64') };
}

// Streams the response into `stream`, reporting progress as a percentage when
// the server announces a length. Resolves with the number of bytes written.
function streamTo(response, stream, onProgress) {
  return new Promise((resolve, reject) => {
    const total = Number(response.headers['content-length']) || 0;
    let written = 0;
    let reported = -1;

    response.on('data', (chunk) => {
      written += chunk.length;

      if (!onProgress || total <= 0) {
        return;
      }

      const percentage = Math.floor((written / total) * 100);
      if (percentage >= reported + 5) {
        reported = percentage - (percentage % 5);
        onProgress(reported);
      }
    });

    response.on('error', reject);
    stream.on('error', reject);
    stream.on('finish', () => resolve(written));

    response.pipe(stream);
  });
}

function readText(url, env) {
  return open(url, env, 0).then((response) => new Promise((resolve, reject) => {
    let body = '';
    response.setEncoding('utf8');
    response.on('data', (chunk) => { body += chunk; });
    response.on('error', reject);
    response.on('end', () => resolve(body));
  }));
}

module.exports = { open, readText, streamTo, proxyUrl, bypassesProxy };
