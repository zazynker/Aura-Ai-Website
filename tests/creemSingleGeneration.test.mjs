import assert from 'node:assert/strict';
import test from 'node:test';
import { createCreemBillingProvider } from '../api/_shared/creemBilling.ts';
import { quoteGenericVideo } from '../utils/singleGenerationQuote.ts';

test('video duration resolves to fixed, non-user-editable product amounts', () => {
  assert.deepEqual([5, 10, 15].map((seconds) => {
    const quote = quoteGenericVideo(seconds);
    return [quote.sku, quote.credits, quote.priceCents];
  }), [
    ['video-edit-480p-5s', 112, 199],
    ['video-edit-480p-10s', 223, 299],
    ['video-edit-480p-15s', 334, 399],
  ]);
  assert.equal(quoteGenericVideo(4.2).sku, 'video-edit-480p-5s');
  assert.throws(() => quoteGenericVideo(16));
});

test('Creem one-time product grants moderated, positive generation credits', async () => {
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, init) => {
    request = { url, init };
    return Response.json({ id: 'prod_test123' });
  };
  try {
    const quote = quoteGenericVideo(5);
    const provider = createCreemBillingProvider('creem_test_example');
    const id = await provider.createGenerationProduct({
      name: 'Dogmilk AI video edit · 5s',
      sku: quote.sku,
      priceCents: quote.priceCents,
      credits: quote.credits,
    });
    assert.equal(id, 'prod_test123');
    assert.equal(request.url, 'https://test-api.creem.io/v1/products');
    const body = JSON.parse(request.init.body);
    assert.equal(body.price, 199);
    assert.equal(body.billing_type, 'onetime');
    assert.equal(body.features[0].customer_credits.amount, '112');
    assert.equal(body.features[0].customer_credits.requires_moderation, true);
    await assert.rejects(() => provider.createGenerationProduct({
      name: 'Invalid', sku: quote.sku, priceCents: 0, credits: 0,
    }));
  } finally {
    globalThis.fetch = originalFetch;
  }
});
