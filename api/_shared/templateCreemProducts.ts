import { createCreemBillingProvider } from './creemBilling.js';
import { usableCreemKey } from './creemEnvironment.js';
import { DANCING_CATS_QUOTE, type SingleGenerationQuote } from '../../utils/singleGenerationQuote.js';

const videoProductKeys = Array.from({ length: 11 }, (_, index) => `CREEM_PRODUCT_VIDEO_EDIT_${index + 5}S`);
const dancingCatsKey = 'CREEM_PRODUCT_DANCING_CATS';

export function templateProductIds(): string[] {
  return [...new Set([
    ...[...videoProductKeys, dancingCatsKey].map((key) => process.env[key] || ''),
    ...(process.env.CREEM_TEMPLATE_PRODUCT_IDS || '').split(','),
  ].map((id) => id.trim()).filter((id) => /^prod_[a-zA-Z0-9_-]+$/.test(id) && id !== 'prod_replace_me'))];
}

export function templateQuoteProductId(quote: SingleGenerationQuote): string | undefined {
  const key = quote.sku === DANCING_CATS_QUOTE.sku ? dancingCatsKey : videoProductKeys[quote.billableSeconds - 5];
  const id = quote.sku.startsWith('prod_') ? quote.sku : key && process.env[key]?.trim();
  return templateProductIds().find((productId) => productId === id);
}

export async function readTemplateCreemProduct(productId: unknown) {
  const key = process.env.CREEM_API_KEY;
  if (!usableCreemKey(key) || typeof productId !== 'string' || !templateProductIds().includes(productId)) return null;
  return createCreemBillingProvider(key).getGenerationProduct(productId);
}
