const fs = require('node:fs');
const { setTimeout: sleep } = require('node:timers/promises');

/**
 * Waits for exact name/version metadata on the public npm registry. Does not publish anything.
 * @param {string} name - npm package name, optionally scoped.
 * @param {string} version - Exact release version, optionally with a prerelease suffix.
 * @param {object} [options={}] - Injectable fetchImpl, wait, and log functions plus retry limits.
 * @param {number} [options.attempts=20] - Maximum number of registry requests.
 * @param {number} [options.intervalMs=15000] - Wait between failed attempts; no delay before the first request.
 * @param {number} [options.timeoutMs=10000] - Abort timeout per request.
 * @returns {Promise<string>} The verified version.
 * @throws Rejects for invalid inputs or exhausted verification attempts.
 */
async function verifyPublishedVersion(name, version, options = {}) {
  if (!/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(name)) {
    throw new Error('Invalid npm package name.');
  }
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
    throw new Error('Invalid release version.');
  }

  const {
    fetchImpl = globalThis.fetch,
    wait = sleep,
    log = console.log,
    attempts = 20,
    intervalMs = 15000,
    timeoutMs = 10000,
  } = options;
  const url = `https://registry.npmjs.org/${encodeURIComponent(name)}/${encodeURIComponent(version)}`;
  let lastError;

  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const response = await fetchImpl(url, {
        cache: 'no-store',
        headers: { accept: 'application/json', 'cache-control': 'no-cache' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error(`Registry returned HTTP ${response.status}`);
      }
      const metadata = await response.json();
      if (metadata.name !== name || metadata.version !== version) {
        throw new Error('Registry metadata does not match the requested package and version');
      }
      return version;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      log(`Waiting for ${name}@${version} (${attempt}/${attempts}): ${lastError}`);
    }
    if (attempt < attempts) await wait(intervalMs);
  }

  throw new Error(
    `Could not verify ${name}@${version} after ${attempts} attempts: ${lastError}. ` +
    'npm may still be processing the accepted upload. Retry the notify job or use notify_only once visible; do not republish solely because verification timed out.'
  );
}

/**
 * Verifies the release version, then writes it to GITHUB_OUTPUT when configured.
 * @param {object} [env=process.env] - Version precedence: PUBLISHED_VERSION, INPUT_VERSION, then package.json.
 * @param {Function} [verify=verifyPublishedVersion] - Async verification function accepting name and version.
 * @returns {Promise<void>} Resolves after verification and output; rejects on verification or file-write errors.
 */
async function main(env = process.env, verify = verifyPublishedVersion) {
  const pkg = require('../package.json');
  const version = env.PUBLISHED_VERSION || env.INPUT_VERSION || pkg.version;
  await verify(pkg.name, version);
  if (env.GITHUB_OUTPUT) fs.appendFileSync(env.GITHUB_OUTPUT, `version=${version}\n`);
  console.log(`Announcing ${pkg.name}@${version}`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { verifyPublishedVersion, main };
