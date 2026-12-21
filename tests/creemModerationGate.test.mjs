import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { screenGenerationIfConfigured } from '../api/_shared/screenGeneration.ts';
import { usableCreemKey } from '../api/_shared/creemEnvironment.ts';

test('moderation imports resolve in deployed Node functions', () => {
  const gate = readFileSync(new URL('../api/_shared/screenGeneration.ts', import.meta.url), 'utf8');
  const provider = readFileSync(new URL('../api/_shared/creemCompliance.ts', import.meta.url), 'utf8');
  assert.match(gate, /from '\.\/creemCompliance\.js'/);
  assert.match(gate, /from '\.\/generationCompliance\.js'/);
  assert.match(provider, /from '\.\/generationCompliance\.js'/);
});

test('generation fails closed without a live Creem key', async () => {
  const prior = process.env.CREEM_API_KEY;
  const priorVercelEnv = process.env.VERCEL_ENV;
  try {
    process.env.VERCEL_ENV = 'production';
    delete process.env.CREEM_API_KEY;
    await assert.rejects(() => screenGenerationIfConfigured('a safe landscape', 'user:gen:1'), /Content review is unavailable/);
    process.env.CREEM_API_KEY = 'creem_test_example';
    await assert.rejects(() => screenGenerationIfConfigured('a safe landscape', 'user:gen:1'), /Content review is unavailable/);
  } finally {
    if (prior === undefined) delete process.env.CREEM_API_KEY;
    else process.env.CREEM_API_KEY = prior;
    if (priorVercelEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = priorVercelEnv;
  }
});

test('preview moderation uses only the Creem sandbox', async () => {
  const priorKey = process.env.CREEM_API_KEY;
  const priorVercelEnv = process.env.VERCEL_ENV;
  const priorFetch = globalThis.fetch;
  try {
    process.env.CREEM_API_KEY = 'creem_test_example';
    process.env.VERCEL_ENV = 'preview';
    globalThis.fetch = async (url) => {
      assert.equal(url, 'https://test-api.creem.io/v1/moderation/prompt');
      return Response.json({ id: 'mod_preview', decision: 'allow' });
    };
    assert.equal((await screenGenerationIfConfigured('safe landscape', 'preview:1')).id, 'mod_preview');
  } finally {
    globalThis.fetch = priorFetch;
    if (priorKey === undefined) delete process.env.CREEM_API_KEY;
    else process.env.CREEM_API_KEY = priorKey;
    if (priorVercelEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = priorVercelEnv;
  }
});

test('preview deployments cannot use a live Creem key', () => {
  const priorVercelEnv = process.env.VERCEL_ENV;
  try {
    process.env.VERCEL_ENV = 'preview';
    assert.equal(usableCreemKey('creem_live_example'), false);
    assert.equal(usableCreemKey('creem_test_example'), true);
    process.env.VERCEL_ENV = 'production';
    assert.equal(usableCreemKey('creem_live_example'), true);
    assert.equal(usableCreemKey('creem_test_example'), false);
  } finally {
    if (priorVercelEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = priorVercelEnv;
  }
});

test('generation only proceeds on live moderation allow', async () => {
  const priorKey = process.env.CREEM_API_KEY;
  const priorFetch = globalThis.fetch;
  const requests = [];
  process.env.CREEM_API_KEY = 'creem_live_example';
  globalThis.fetch = async (url, init) => {
    requests.push({ url, body: JSON.parse(init.body) });
    return Response.json({ id: `mod_${requests.length}`, decision: requests.length === 1 ? 'allow' : requests.length === 2 ? 'flag' : 'deny' });
  };
  try {
    const result = await screenGenerationIfConfigured('a safe landscape', 'user:gen:1');
    assert.equal(result.id, 'mod_1');
    assert.equal(requests[0].url, 'https://api.creem.io/v1/moderation/prompt');
    assert.deepEqual(requests[0].body, { prompt: 'a safe landscape', external_id: 'user:gen:1' });
    await assert.rejects(() => screenGenerationIfConfigured('flagged', 'user:gen:2'), /could not be processed/);
    await assert.rejects(() => screenGenerationIfConfigured('denied', 'user:gen:3'), /could not be processed/);
  } finally {
    globalThis.fetch = priorFetch;
    if (priorKey === undefined) delete process.env.CREEM_API_KEY;
    else process.env.CREEM_API_KEY = priorKey;
  }
});
