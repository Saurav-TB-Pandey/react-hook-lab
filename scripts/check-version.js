/**
 * Version guard.
 *
 * Default mode (PRs / local `npm run validate`):
 *   Fails if files in src/ changed relative to the base branch but the
 *   package.json version was not bumped.
 *
 * `--against-npm` mode (publish workflow):
 *   Checks whether package.json's exact version appears in the registry's published versions.
 *   Writes `should_publish=true|false` and `version=<x.y.z>` to $GITHUB_OUTPUT.
 *   An already-published version is skipped (not an error), so README-only
 *   pushes don't fail the workflow.
 *
 * Any unexpected error exits non-zero (fail closed).
 */
const { execFileSync, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

function git(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function fail(message) {
  console.error(`\n❌ ERROR: ${message}\n`);
  process.exit(1);
}

function setOutput(name, value) {
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
  }
}

function checkAgainstNpm() {
  const current = pkg.version;
  if (!SEMVER.test(current)) fail(`package.json version "${current}" is not valid semver.`);
  if (!/^[a-z0-9@/._-]+$/.test(pkg.name)) fail(`Unexpected package name "${pkg.name}".`);

  let published = null;
  try {
    // `npm` is a .cmd shim on Windows, so run through the shell; the package
    // name was validated above, so it is safe to interpolate.
    published = execSync(`npm view ${pkg.name} versions --json`, {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  } catch (error) {
    const stderr = String(error.stderr || '');
    if (!/E404|404 Not Found/.test(stderr)) {
      fail(`Could not query the npm registry: ${stderr || error.message}`);
    }
    published = '[]'; // Package has never been published.
  }

  let versions = JSON.parse(published || '[]');
  if (!Array.isArray(versions)) versions = [versions];

  setOutput('version', current);
  if (versions.includes(current)) {
    console.log(`ℹ️ Version ${current} is already on npm. Skipping publish.`);
    setOutput('should_publish', 'false');
    return;
  }
  console.log(`✅ Version ${current} is not yet published. Proceeding.`);
  setOutput('should_publish', 'true');
}

function checkAgainstBaseBranch() {
  if (!fs.existsSync(path.join(ROOT, 'src'))) return;

  let baseBranch = 'origin/master';
  try {
    git(['rev-parse', '--verify', '--quiet', 'origin/master']);
  } catch {
    try {
      git(['rev-parse', '--verify', '--quiet', 'master']);
      baseBranch = 'master';
    } catch {
      fail('Neither origin/master nor master exists. Fetch the base branch (e.g. checkout with fetch-depth: 0).');
    }
  }

  const uncommittedSrcChanges = git(['status', '--porcelain', '--', 'src/']);

  let mergeBase;
  try {
    mergeBase = git(['merge-base', baseBranch, 'HEAD']);
  } catch {
    fail(`Could not find a merge base with ${baseBranch}. Is this a shallow clone? Use fetch-depth: 0.`);
  }
  const committedSrcChanges = git(['diff', `${mergeBase}...HEAD`, '--name-only', '--', 'src/']);

  if (!uncommittedSrcChanges && !committedSrcChanges) {
    console.log('✅ No changes in src/ directory detected. Version bump check passed.');
    return;
  }

  let baseVersion;
  try {
    baseVersion = JSON.parse(git(['show', `${baseBranch}:package.json`])).version;
  } catch {
    fail(`Could not read package.json on ${baseBranch}.`);
  }

  if (pkg.version === baseVersion) {
    fail(
      `Changes detected in src/ but package.json version was not bumped!\n` +
        `Current version (${pkg.version}) is identical to the version on ${baseBranch}.\n` +
        `Please bump the version in package.json (e.g. npm version patch) before validating or publishing.`
    );
  }

  console.log(`✅ Version bumped correctly: ${baseVersion} -> ${pkg.version}`);
}

try {
  if (process.argv.includes('--against-npm')) {
    checkAgainstNpm();
  } else {
    checkAgainstBaseBranch();
  }
} catch (error) {
  fail(`Version check failed unexpectedly: ${error.message}`);
}
