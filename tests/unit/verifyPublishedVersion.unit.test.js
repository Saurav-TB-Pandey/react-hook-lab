const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { verifyPublishedVersion, main } = require('../../scripts/verify-published-version');

const name = 'react-hook-lab';
const version = '1.15.1';
const silent = () => {};
const published = () => new Response(JSON.stringify({ name, version }));

test('publication verification waits beyond the old six attempts for npm processing', async () => {
  let requests = 0;
  const delays = [];
  const messages = [];
  const result = await verifyPublishedVersion(name, version, {
    fetchImpl: async (url, options) => {
      requests++;
      assert.equal(url, 'https://registry.npmjs.org/react-hook-lab/1.15.1');
      assert.equal(options.cache, 'no-store');
      assert.equal(options.headers['cache-control'], 'no-cache');
      assert.ok(options.signal instanceof AbortSignal);
      return requests <= 6 ? new Response('{}', { status: 404 }) : published();
    },
    wait: async (delay) => delays.push(delay),
    log: (message) => messages.push(message),
  });
  assert.equal(result, version);
  assert.equal(requests, 7);
  assert.deepEqual(delays, Array(6).fill(15000));
  assert.ok(messages.every((message) => message.includes('HTTP 404')));
});

test('publication verification has a finite retry budget and no final sleep', async () => {
  let requests = 0;
  let sleeps = 0;
  await assert.rejects(verifyPublishedVersion(name, version, {
    fetchImpl: async () => { requests++; return new Response('{}', { status: 404 }); },
    wait: async () => { sleeps++; },
    log: silent,
  }), /after 20 attempts.*HTTP 404.*do not republish/);
  assert.equal(requests, 20);
  assert.equal(sleeps, 19);
});

test('publication verification retries transient HTTP, network and JSON errors', async () => {
  const failures = [
    () => new Response('{}', { status: 429 }),
    () => new Response('{}', { status: 503 }),
    () => { throw new Error('network unavailable'); },
    () => new Response('not JSON'),
    () => new Response(JSON.stringify({ name, version: '1.15.0' })),
    () => new Response(JSON.stringify({ name: 'another-package', version })),
    published,
  ];
  let requests = 0;
  assert.equal(await verifyPublishedVersion(name, version, {
    fetchImpl: async () => failures[requests++](), wait: async () => {}, log: silent,
  }), version);
  assert.equal(requests, failures.length);
});

test('publication verification aborts a stalled request and fails closed', async () => {
  const keepAlive = setInterval(silent, 1000);
  try {
    await assert.rejects(verifyPublishedVersion(name, version, {
      attempts: 1,
      timeoutMs: 10,
      fetchImpl: async (url, { signal }) => new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      }),
      log: silent,
    }), /after 1 attempts/);
  } finally {
    clearInterval(keepAlive);
  }
});

test('publication verification rejects invalid inputs before making requests', async () => {
  const fetchImpl = async () => assert.fail('must not request invalid release');
  for (const invalid of ['1.2.3\nversion=evil', '../1.2.3', 'latest', '']) {
    await assert.rejects(verifyPublishedVersion(name, invalid, { fetchImpl }), /Invalid release/);
  }
  await assert.rejects(verifyPublishedVersion('../package', version, { fetchImpl }), /Invalid npm/);
});

test('publication verification accepts scoped packages and prereleases', async () => {
  const scopedName = '@example/hooks';
  const prerelease = '1.2.3-beta.1';
  assert.equal(await verifyPublishedVersion(scopedName, prerelease, {
    fetchImpl: async (url) => {
      assert.equal(url, 'https://registry.npmjs.org/%40example%2Fhooks/1.2.3-beta.1');
      return new Response(JSON.stringify({ name: scopedName, version: prerelease }));
    },
  }), prerelease);
});

test('Actions output uses published, manual or package version only after verification', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-published-'));
  const output = path.join(directory, 'output');
  const pkg = require('../../package.json');
  try {
    for (const [env, expected] of [
      [{ PUBLISHED_VERSION: '1.2.3', INPUT_VERSION: '9.9.9' }, '1.2.3'],
      [{ INPUT_VERSION: '2.3.4' }, '2.3.4'],
      [{}, pkg.version],
    ]) {
      fs.writeFileSync(output, '');
      await main({ ...env, GITHUB_OUTPUT: output }, async (actualName, actualVersion) => {
        assert.equal(actualName, pkg.name);
        assert.equal(actualVersion, expected);
        assert.equal(fs.readFileSync(output, 'utf8'), '');
      });
      assert.equal(fs.readFileSync(output, 'utf8'), `version=${expected}\n`);
    }
    fs.writeFileSync(output, '');
    await assert.rejects(main({ GITHUB_OUTPUT: output }, async () => {
      throw new Error('still processing');
    }), /still processing/);
    assert.equal(fs.readFileSync(output, 'utf8'), '');
  } finally {
    fs.unlinkSync(output);
    fs.rmdirSync(directory);
  }
});
