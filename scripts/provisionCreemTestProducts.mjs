/** Test-only product setup. Dry-run by default; pass --apply to create missing products.
 * Run with Node 24 and --experimental-transform-types. Never commit an API key.
 */
import { createCreemBillingProvider } from '../api/_shared/creemBilling.ts';
import { DANCING_CATS_QUOTE, quoteGenericVideo } from '../utils/singleGenerationQuote.ts';

const apiKey = process.env.CREEM_API_KEY;
if (!apiKey?.startsWith('creem_test_')) {
  throw new Error('A Creem TEST API key is required; this script cannot change live products.');
}
const apply = process.argv.includes('--apply');
const provider = createCreemBillingProvider(apiKey);
const allProducts = [];

for (let page = 1; page <= 20; page += 1) {
  const response = await fetch(`https://test-api.creem.io/v1/products/search?page_number=${page}&page_size=100`, {
    headers: { 'x-api-key': apiKey }, signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Could not list Creem test products (${response.status}).`);
  const body = await response.json();
  if (!Array.isArray(body.items)) throw new Error('Invalid Creem product list.');
  allProducts.push(...body.items);
  if (!body.pagination?.next_page) break;
  if (page === 20) throw new Error('Product list is too large to verify safely.');
}

const offers = Array.from({ length: 11 }, (_, index) => {
  const seconds = index + 5;
  return { name: `Dogmilk AI video edit · ${seconds}s`, quote: quoteGenericVideo(seconds) };
});
offers.push({ name: 'Dogmilk AI Dancing Cats · 1 generation', quote: DANCING_CATS_QUOTE });

for (const { name, quote } of offers) {
  const marker = `(${quote.sku}).`;
  const matches = allProducts.filter((product) =>
    typeof product.description === 'string' && product.description.includes(marker));
  if (matches.length > 1) throw new Error(`Duplicate test products for ${quote.sku}; resolve manually.`);
  if (matches.length === 1) {
    const found = await provider.getGenerationProduct(matches[0].id);
    if (found.priceCents !== quote.priceCents || found.credits !== quote.credits) {
      throw new Error(`Existing test product for ${quote.sku} has the wrong price or credits.`);
    }
    console.log(`${quote.sku}: existing ${found.id} · ${found.credits} credits · $${(found.priceCents / 100).toFixed(2)}`);
    continue;
  }
  if (!apply) {
    console.log(`${quote.sku}: would create · ${quote.credits} credits · $${(quote.priceCents / 100).toFixed(2)}`);
    continue;
  }
  const id = await provider.createGenerationProduct({
    name,
    sku: quote.sku,
    priceCents: quote.priceCents,
    credits: quote.credits,
  });
  console.log(`${quote.sku}: created ${id} · ${quote.credits} credits · $${(quote.priceCents / 100).toFixed(2)}`);
}
