import assert from 'node:assert/strict';
import test from 'node:test';
import { screenGenerationIfConfigured } from '../api/_shared/screenGeneration.ts';

test('generation fails closed without a live Creem key', async () => {
  const prior = process.env.CREEM_API_KEY;
  try {
    delete process.env.CREEM_API_KEY;
    await assert.rejects(() => screenGenerationIfConfigured('a safe landscape', 'user:gen:1'), /Content review is unavailable/);
    process.env.CREEM_API_KEY = 'creem_test_example';
    await assert.rejects(() => screenGenerationIfConfigured('a safe landscape', 'user:gen:1'), /Content review is unavailable/);
  } finally {
    if (prior === undefined) delete process.env.CREEM_API_KEY;
    else process.env.CREEM_API_KEY = prior;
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
