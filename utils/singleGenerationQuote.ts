import { genericVideoCashPriceCents } from './genericVideoTemplate.ts';
import { estimateSeedanceCredits } from './seedancePricing.ts';

/** Fixed one-time products for the 480p video-edit template.
 * Both checkout and generation must use this quote; never trust client totals.
 */
export interface SingleGenerationQuote {
  sku: string;
  billableSeconds: number;
  credits: number;
  priceCents: number;
}

export function quoteGenericVideo(sourceSeconds: number): SingleGenerationQuote {
  if (!Number.isFinite(sourceSeconds) || sourceSeconds < 4 || sourceSeconds > 15) {
    throw new Error('Original video must be 4–15 seconds.');
  }
  const billableSeconds = Math.ceil(sourceSeconds);
  return {
    sku: `video-edit-480p-${billableSeconds}s`,
    billableSeconds,
    credits: estimateSeedanceCredits(billableSeconds, billableSeconds),
    priceCents: genericVideoCashPriceCents(billableSeconds),
  };
}
