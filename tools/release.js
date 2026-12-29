// Turns changes of the script on main into a release. Run by
// .github/workflows/release.yml, not meant to be run by hand.
//
// Tampermonkey takes updates from main and only looks at @version, so the
// release happens the moment a higher version lands there. main accepts
// nothing but pull requests with passing tests, and this is no exception:
// the version goes through a pull request of its own.
//
// Every step looks at what is there instead of relying on an earlier run, so
// starting it again after a failure is safe.

const fs = require('fs');
const { execFileSync } = require('child_process');

const REPO = process.env.GITHUB_REPOSITORY;
const API = `repos/${REPO}`;
const POLL_SECONDS = Number(process.env.POLL_SECONDS || 15);
const SCRIPT = 'poe-trade-improve.user.js';
const FILES = [SCRIPT, 'poe-trade-improve.meta.js'];
const VERSION_LINE = /^(\/\/ @version\s+)(\d+(?:\.\d+)+)$/m;

const run = (command, args) => execFileSync(command, args, {
  encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit']
}).trim();
const git = (...args) => run('git', args);
const api = (...args) => run('gh', ['api', ...args]);
const wait = (seconds) => new Promise((done) => setTimeout(done, seconds * 1000));

const versionIn = (text) => text.match(VERSION_LINE)[2];
const compare = (a, b) => {
  const [x, y] = [a, b].map((version) => version.split('.').map(Number));
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  }
  return 0;
};
// 5.9 is followed by 5.10; Tampermonkey compares the parts as numbers too
const next = (version) => {
  const parts = version.split('.').map(Number);
  return `${parts[0]}.${parts[1] + 1}`;
};

function readState() {
  git('fetch', '--quiet', '--tags', 'origin', 'main');
  git('checkout', '--quiet', '--detach', 'FETCH_HEAD');
  const version = versionIn(fs.readFileSync(SCRIPT, 'utf8'));
  const tags = git('tag', '--list', 'v*').split('\n')
    .filter((tag) => /^v\d+(\.\d+)+$/.test(tag))
    .map((tag) => tag.slice(1)).sort(compare);
  const newest = tags[tags.length - 1];
  // Whatever came in together with the current version is part of it
  const since = git('log', '--first-parent', '-m', '-1', '--format=%H',
    '-G^// @version', '--', SCRIPT);
  const changed = git('diff', '--name-only', since, 'HEAD', '--', ...FILES) !== '';
  // Undoing a release lowers the version, which Tampermonkey would ignore
  const wentBack = !!newest && compare(version, newest) < 0;
  return { version, tags, newest, needsVersion: changed || wentBack };
}

async function raiseVersion({ version, newest }) {
  const target = next(newest && compare(newest, version) > 0 ? newest : version);
  const branch = `release/v${target}`;
  console.log(`Raising ${version} to ${target}`);

  for (const file of FILES) {
    fs.writeFileSync(file,
      fs.readFileSync(file, 'utf8').replace(VERSION_LINE, `$1${target}`));
  }
  git('commit', '--quiet', '-m', `Release ${target}`, '--', ...FILES);
  const head = git('rev-parse', 'HEAD');
  git('push', '--quiet', '--force', 'origin', `HEAD:refs/heads/${branch}`);

  // GitHub starts no tests by itself for what a workflow pushes
  api('-X', 'POST', `${API}/actions/workflows/test.yml/dispatches`, '-f', `ref=${branch}`);
  let result = '';
  for (let i = 0; i < 40 && !result; i++) {
    await wait(POLL_SECONDS);
    result = api(`${API}/commits/${head}/check-runs?check_name=test`, '--jq',
      '[.check_runs[] | select(.app.slug == "github-actions" and .status == "completed")][0].conclusion // ""');
  }
  if (result !== 'success') {
    throw new Error(`Tests for ${target}: ${result || 'no result in time'}. ` +
      `The version stays at ${version}, so nobody is offered an update.`);
  }
  // The rule for main does not count a run started by hand or by a workflow,
  // so its result is reported once more as a status of the tested commit.
  // Never move this above the check: it is what lets the version into main.
  api('-X', 'POST', `${API}/statuses/${head}`, '-f', 'state=success', '-f', 'context=test',
    '-f', 'description=Passed in the run started by the release workflow', '--silent');

  const owner = REPO.split('/')[0];
  let number = api(`${API}/pulls?state=open&head=${owner}:${branch}`, '--jq', '.[0].number // ""');
  if (!number) {
    try {
      number = api(`${API}/pulls`, '-f', `title=Release ${target}`, '-f', `head=${branch}`,
        '-f', 'base=main', '-f', 'body=Raises the version, nothing else. Merged automatically.',
        '--jq', '.number');
    } catch {
      throw new Error('The release pull request could not be opened. Under Settings > Actions > ' +
        'General, "Allow GitHub Actions to create and approve pull requests" has to be ticked. ' +
        'Then run this workflow again.');
    }
  }
  // A pull request opened just now may need a moment before it can be merged
  for (let attempt = 1; ; attempt++) {
    try {
      // With the commit named, nothing untested can slip in
      api('-X', 'PUT', `${API}/pulls/${number}/merge`, '-f', 'merge_method=squash',
        '-f', `sha=${head}`, '-f', `commit_title=Release ${target} (#${number})`,
        '-f', 'commit_message=', '--silent');
      return;
    } catch {
      if (attempt === 4) {
        throw new Error(`${target} is not released yet: pull request ${number} could not be ` +
          'merged automatically. Open it, approve the waiting workflows if there are any, and ' +
          'merge it. The release then completes itself.');
      }
      await wait(POLL_SECONDS);
    }
  }
}

function changesSince(tag) {
  if (!tag) return 'First version published here as a release.';
  const commits = git('log', '--first-parent', '--format=%H', `${tag}..HEAD`, '--', ...FILES);
  const lines = commits.split('\n').filter(Boolean).flatMap((sha) => {
    const pulls = api(`${API}/commits/${sha}/pulls`, '--jq',
      '.[] | select(.merged_at) | [.number, .head.ref, .title] | @json')
      .split('\n').filter(Boolean).map((line) => JSON.parse(line));
    if (!pulls.length) {
      // GitHub needs a moment to link a commit to its pull request, and the
      // release commit is only seconds old at this point
      const subject = git('log', '-1', '--format=%s', sha);
      return /^Release \d+(\.\d+)+( \(#\d+\))?$/.test(subject) ? [] : [`- ${subject}`];
    }
    return pulls.filter(([, ref]) => !ref.startsWith('release/'))
      .map(([number, , title]) => `- ${title} (#${number})`);
  });
  return [...new Set(lines)].join('\n') || 'No changes to the script.';
}

function publish({ version, newest }) {
  const tag = `v${version}`;
  const install = `https://github.com/${REPO}/raw/refs/tags/${tag}/${SCRIPT}`;
  fs.writeFileSync('release-notes.md', `${changesSince(newest && `v${newest}`)}\n\n` +
    `[Install this version](${install}). Existing installations update by themselves.\n`);
  api(`${API}/releases`, '-f', `tag_name=${tag}`, '-f', `name=${version}`,
    '-f', `target_commitish=${git('rev-parse', 'HEAD')}`, '-F', 'body=@release-notes.md', '--silent');
  fs.rmSync('release-notes.md');
  console.log(`Published ${version}`);
}

(async () => {
  let state = readState();
  if (state.needsVersion) {
    await raiseVersion(state);
    state = readState();
    if (state.needsVersion) {
      console.log('The script changed again meanwhile; the next run takes care of that.');
      return;
    }
  }
  if (state.tags.includes(state.version)) console.log(`${state.version} is already published`);
  else publish(state);
})().catch((error) => {
  console.log(`::error::${error.message.split('\n')[0]}`);
  process.exit(1);
});
