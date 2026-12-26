import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createCreemBillingProvider } from '../api/_shared/creemBilling.ts';
import { quoteGenericVideo, quotePublishedVideo } from '../utils/singleGenerationQuote.ts';
import { resolveQuickUseStepExecution } from '../workflows/quickUseReuse.ts';

test('shared quote imports resolve in deployed Node functions', () => {
  const source = readFileSync(new URL('../utils/singleGenerationQuote.ts', import.meta.url), 'utf8');
  assert.match(source, /from '\.\/genericVideoTemplate\.js'/);
  assert.match(source, /from '\.\/seedancePricing\.js'/);
});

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
  assert.equal(quoteGenericVideo(4).credits, 112);
  assert.throws(() => quoteGenericVideo(16));
});

test('Dancing Cats uses a dedicated $1.99 product covering all 123 credits', () => {
  const templateId = '5a24ca4b-9159-4eb1-b9f4-7c1a397c2600';
  const steps = [{
    id: 'seedance-reference', capability: 'video.seedance_reference',
    parameters: { duration: 5 },
    inputs: [{ slot: 'source_video', source: 'template_asset', assetType: 'video', templateAssetId: 'source' }],
  }];
  const definition = { blocks: [{ candidateId: 'quick-use:input:seedance-reference:reference_image' }] };
  for (const duration of [5, 6.04, null]) {
    const assets = [{ id: 'source', asset_type: 'video', duration_seconds: duration }];
    assert.deepEqual(quotePublishedVideo(templateId, steps, definition, assets), {
      sku: 'dancing-cats-480p-5s', billableSeconds: 5, priceCents: 199, credits: 123,
    });
  }
  const assets = [{ id: 'source', asset_type: 'video', duration_seconds: 5 }];
  assert.deepEqual(quotePublishedVideo('another-template', steps, definition, assets), quoteGenericVideo(5));
  assert.equal(quotePublishedVideo(templateId, steps, {
    blocks: [{ candidateId: 'quick-use:input:seedance-reference:source_video' }],
  }, assets), null);
});

test('a fixed 12s Seedance template follows its selected product after repricing', () => {
  const product = { id: 'prod_12s', priceCents: 339, credits: 267 };
  const step = {
    id: 'seedance', capability: 'video.seedance_reference',
    parameters: { duration: 12, creemProductId: product.id, cashPriceCents: 339 },
    inputs: [{ slot: 'source_video', source: 'template_asset', assetType: 'video', templateAssetId: 'source' }],
  };
  const definition = { blocks: [{ candidateId: 'quick-use:input:seedance:reference_image' }] };
  const assets = [{ id: 'source', asset_type: 'video', duration_seconds: 11.6 }];
  const quote = (candidate) => quotePublishedVideo('millionaire', [step], definition, assets, candidate);
  assert.deepEqual(quote(product), { sku: product.id, billableSeconds: 12, priceCents: 339, credits: 267 });
  assert.equal(quote({ ...product, credits: 266 }), null);
  assert.equal(quote({ ...product, priceCents: 299 }), null);
  const replacement = { ...product, id: 'prod_replacement', priceCents: 299 };
  step.parameters = { ...step.parameters, creemProductId: replacement.id, cashPriceCents: 299 };
  assert.equal(quote(product), null);
  assert.equal(quote(replacement)?.priceCents, 299);
});

test('an untouched Seedance form still generates instead of returning its sample result', () => {
  const step = { id: 'seedance', order: 1, capability: 'video.seedance_reference', inputs: [], output: { assetType: 'video' } };
  const decisions = resolveQuickUseStepExecution({
    workflow: { schemaVersion: 1, steps: [] }, definition: { blocks: [] }, steps: [step], values: {},
    templateStepResults: { seedance: { url: 'https://example.com/sample.mp4', type: 'video' } },
  });
  assert.equal(decisions.get('seedance')?.mode, 'generate');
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

test('checkout fixes units and request ID so retries cannot create another purchase intent', async () => {
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, init) => {
    request = { url, init };
    return Response.json({ id: 'ch_test123', checkout_url: 'https://checkout.creem.io/test123' });
  };
  try {
    const provider = createCreemBillingProvider('creem_test_example');
    const result = await provider.createCheckout({
      productId: 'prod_test123',
      customerId: 'cust_test123',
      successUrl: 'https://www.dogmilkai.com/#/checkout-return',
      requestId: 'single-run-test-123',
      referenceId: 'user-run-123',
    });
    assert.equal(result.id, 'ch_test123');
    assert.equal(result.url, 'https://checkout.creem.io/test123');
    assert.equal(request.url, 'https://test-api.creem.io/v1/checkouts');
    const body = JSON.parse(request.init.body);
    assert.equal(body.request_id, 'single-run-test-123');
    assert.equal(body.units, 1);
    assert.equal(body.product_id, 'prod_test123');
    assert.equal(body.customer.id, 'cust_test123');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('checkout catalog rejects products with missing or unmoderated credits', async () => {
  const originalFetch = globalThis.fetch;
  const product = {
    id: 'prod_test123', status: 'active', billing_type: 'onetime',
    currency: 'USD', price: 199,
    features: [{ type: 'customerCredits', customer_credits: {
      amount: '112', unit_label: 'credits', requires_moderation: true,
    } }],
  };
  globalThis.fetch = async () => Response.json(product);
  try {
    const provider = createCreemBillingProvider('creem_test_example');
    assert.deepEqual(await provider.getGenerationProduct('prod_test123'), {
      id: 'prod_test123', priceCents: 199, credits: 112,
    });
    product.features[0].customer_credits.requires_moderation = false;
    await assert.rejects(() => provider.getGenerationProduct('prod_test123'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('customer and generation wallet lookup never substitutes another wallet', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes('/v1/customers?email=')) return Response.json({ id: 'cust_abc' });
    return Response.json({ object: 'list', data: [
      { id: 'cca_other', customer_id: 'cust_abc', name: 'loyalty', status: 'active' },
      { id: 'cca_generation', customer_id: 'cust_abc', name: 'generation', status: 'active' },
      { id: 'cca_wrong', customer_id: 'cust_other', name: 'generation', status: 'active' },
    ] });
  };
  try {
    const provider = createCreemBillingProvider('creem_test_example');
    assert.equal(await provider.findCustomerByEmail('user@example.com'), 'cust_abc');
    assert.equal(await provider.findGenerationWallet('cust_abc'), 'cca_generation');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
