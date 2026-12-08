import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import { Readable } from 'node:stream';
import { hostedServiceFetch } from '../server/providers.js';

test('a hosted connection stays on the address it checked and skips a private redirect', async (t) => {
  const calls = [];
  let location = '';
  let redirectOnce = false;
  t.mock.method(https, 'request', (url, options, callback) => {
    calls.push({ href: String(url), options });
    const redirecting = redirectOnce;
    redirectOnce = false;
    const req = {
      write() { return true; },
      destroy() { return this; },
      setTimeout() { return this; },
      on() { return this; },
      end() {
        const res = Readable.from([Buffer.from('ok')]);
        res.statusCode = redirecting ? 302 : 200;
        res.headers = { location };
        process.nextTick(() => callback(res));
      },
    };
    return req;
  });

  let lookups = 0;
  const lookup = async (host) => {
    if (host === 'rebind.example') {
      lookups += 1;
      return [{ address: '203.0.113.40', family: 4 }];
    }
    if (host === 'metadata.example') return [{ address: '169.254.169.254', family: 4 }];
    if (host === 'cdn.example') return [{ address: '198.51.100.10', family: 4 }];
    return [{ address: '10.0.0.8', family: 4 }];
  };

  const res = await hostedServiceFetch('https://rebind.example/v1/models', { method: 'GET' }, { lookup });
  assert.equal(res.status, 200);
  assert.equal(await res.text(), 'ok');
  assert.equal(lookups, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.servername, 'rebind.example');
  const answered = await new Promise((resolve, reject) => {
    calls[0].options.lookup('rebind.example', { all: true }, (err, rows) => (err ? reject(err) : resolve(rows[0].address)));
  });
  assert.equal(answered, '203.0.113.40');
  assert.equal(lookups, 1);

  calls.length = 0;
  location = 'https://metadata.example/latest';
  redirectOnce = true;
  lookups = 0;
  await assert.rejects(
    hostedServiceFetch('https://rebind.example/v1/models', { method: 'POST', body: '{}', headers: { authorization: 'Bearer secret' } }, { lookup }),
    /private or link-local/,
  );
  assert.equal(calls.length, 1);

  calls.length = 0;
  location = 'http://100.64.1.8/v1';
  redirectOnce = true;
  await assert.rejects(
    hostedServiceFetch('https://rebind.example/v1/models', { method: 'GET' }, { lookup }),
    /private or link-local/,
  );
  assert.equal(calls.length, 1);

  calls.length = 0;
  location = 'https://cdn.example/v1';
  redirectOnce = true;
  lookups = 0;
  const followed = await hostedServiceFetch('https://rebind.example/v1/models', { method: 'GET' }, { lookup });
  assert.equal(followed.status, 200);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].options.servername, 'cdn.example');
  const next = await new Promise((resolve, reject) => {
    calls[1].options.lookup('cdn.example', { all: true }, (err, rows) => (err ? reject(err) : resolve(rows[0].address)));
  });
  assert.equal(next, '198.51.100.10');
});

function fakeRequest(calls) {
  return (url, options, callback) => {
    calls.push({ href: String(url), options });
    const req = {
      write() { return true; },
      destroy() { return this; },
      setTimeout() { return this; },
      on() { return this; },
      end() {
        const res = Readable.from([Buffer.from('ok')]);
        res.statusCode = 200;
        res.headers = {};
        process.nextTick(() => callback(res));
      },
    };
    return req;
  };
}

test('a hosted HTTPS address that is an IP does not use that IP as the TLS server name', async (t) => {
  const calls = [];
  const respond = fakeRequest(calls);
  t.mock.method(https, 'request', respond);
  const noDns = async () => {
    throw new Error('dns should not run for an address');
  };
  for (const [url, address] of [
    ['https://8.8.8.8/v1', '8.8.8.8'],
    ['https://[2001:4860:4860::8888]/v1', '2001:4860:4860::8888'],
  ]) {
    calls.length = 0;
    const res = await hostedServiceFetch(url, { method: 'GET' }, { lookup: noDns });
    assert.equal(res.status, 200, url);
    assert.equal(calls[0].options.servername, undefined, url);
    const pinned = await new Promise((resolve, reject) => {
      calls[0].options.lookup('ignored', { all: true }, (err, rows) => (err ? reject(err) : resolve(rows[0].address)));
    });
    assert.equal(pinned, address, url);
  }
});

test('an HTTPS to HTTP redirect does not carry the provider key', async (t) => {
  const calls = [];
  let redirectOnce = true;
  const capture = (url, options, callback) => {
    calls.push({ href: String(url), protocol: new URL(String(url)).protocol, options });
    const redirecting = redirectOnce;
    redirectOnce = false;
    const req = {
      write() { return true; },
      destroy() { return this; },
      setTimeout() { return this; },
      on() { return this; },
      end() {
        const res = Readable.from([Buffer.from('ok')]);
        res.statusCode = redirecting ? 302 : 200;
        res.headers = { location: redirecting ? 'http://rebind.example/v1' : '' };
        process.nextTick(() => callback(res));
      },
    };
    return req;
  };
  t.mock.method(https, 'request', capture);
  t.mock.method(http, 'request', capture);
  const lookup = async () => [{ address: '203.0.113.40', family: 4 }];
  const res = await hostedServiceFetch('https://rebind.example/v1', {
    method: 'POST',
    body: '{}',
    headers: { authorization: 'Bearer secret', 'x-api-key': 'sk-test', accept: 'application/json' },
  }, { lookup });
  assert.equal(res.status, 200);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].protocol, 'https:');
  assert.equal(calls[1].protocol, 'http:');
  const forwarded = calls[1].options.headers || {};
  const names = Object.keys(forwarded).map((name) => name.toLowerCase());
  assert.equal(names.includes('authorization'), false);
  assert.equal(names.includes('x-api-key'), false);
  assert.equal(forwarded.accept || forwarded.Accept, 'application/json');
  const pinned = await new Promise((resolve, reject) => {
    calls[1].options.lookup('rebind.example', {}, (err, address) => (err ? reject(err) : resolve(address)));
  });
  assert.equal(pinned, '203.0.113.40');
});
