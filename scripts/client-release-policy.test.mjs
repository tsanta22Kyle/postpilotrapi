import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeCommits } from '@semantic-release/commit-analyzer';
import { clientCommitAnalyzerConfig } from '../packages/typescript-client/release.config.mjs';

function releaseFor({ type, scope, breaking = false }) {
  const message = `${type}(${scope})${breaking ? '!' : ''}: test release rule${
    breaking ? '\n\nBreaking change.' : ''
  }`;
  const logs = [];
  return analyzeCommits(clientCommitAnalyzerConfig, {
    cwd: process.cwd(),
    commits: [{ message }],
    logger: {
      log(...args) {
        logs.push(args);
      },
    },
  });
}

test('API and client scopes map Conventional Commits to SemVer releases', async () => {
  assert.equal(await releaseFor({ type: 'feat', scope: 'api' }), 'minor');
  assert.equal(await releaseFor({ type: 'feat', scope: 'client' }), 'minor');
  assert.equal(await releaseFor({ type: 'fix', scope: 'api' }), 'patch');
  assert.equal(await releaseFor({ type: 'perf', scope: 'client' }), 'patch');
  assert.equal(
    await releaseFor({ type: 'fix', scope: 'api', breaking: true }),
    'major',
  );
});

test('backend scopes never trigger a client release', async () => {
  assert.equal(await releaseFor({ type: 'feat', scope: 'backend' }), null);
  assert.equal(await releaseFor({ type: 'fix', scope: 'ci' }), null);
  assert.equal(await releaseFor({ type: 'docs', scope: 'api' }), null);
});
