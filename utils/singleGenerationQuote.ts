import { genericVideoCashPriceCents } from './genericVideoTemplate.js';
import { estimateSeedanceCredits, priceSeedanceCredits, SEEDANCE_CREDITS, type SeedanceQuality } from './seedancePricing.js';
import type { WorkflowStep } from '../workflows/types.js';
import type { QuickUseDefinition } from '../workflows/quickUseTypes.js';

/** Fixed one-time products for 480p video templates.
 * Both checkout and generation must use this quote; never trust client totals.
 */
export interface SingleGenerationQuote {
  sku: string;
  billableSeconds: number;
  credits: number;
  priceCents: number;
}

export interface TemplateCreemProduct {
  id: string;
  priceCents: number;
  credits: number;
}

export const DANCING_CATS_QUOTE: SingleGenerationQuote = {
  sku: 'dancing-cats-480p-5s',
  billableSeconds: 5,
  credits: SEEDANCE_CREDITS,
  priceCents: 199,
};

export function quoteGenericVideo(sourceSeconds: number): SingleGenerationQuote {
  if (!Number.isFinite(sourceSeconds) || sourceSeconds < 4 || sourceSeconds > 15) {
    throw new Error('Original video must be 4–15 seconds.');
  }
  // The smallest checkout product covers up to five seconds, including a 4s upload.
  const billableSeconds = Math.max(5, Math.ceil(sourceSeconds));
  return {
    sku: `video-edit-480p-${billableSeconds}s`,
    billableSeconds,
    credits: estimateSeedanceCredits(billableSeconds, billableSeconds),
    priceCents: genericVideoCashPriceCents(billableSeconds),
  };
}

export function quotePublishedVideo(
  templateId: string,
  steps: WorkflowStep[],
  definition: QuickUseDefinition | null,
  assets: Array<{ id: string; asset_type: string; duration_seconds: number | null }>,
  product?: TemplateCreemProduct | null,
): SingleGenerationQuote | null {
  if (steps.length !== 1 || !definition) return null;
  const [step] = steps;
  const quality = step.parameters.quality ?? '480p';
  if (step.capability !== 'video.seedance_reference' || !['480p', '720p', '1080p'].includes(String(quality))) return null;

  const videos = step.inputs.filter((input) => input.assetType === 'video');
  const source = videos.find((input) => input.slot === 'source_video');
  if (!source || videos.some((input) => input.source !== 'template_asset')) return null;
  const videoBlocks = new Set(videos.map((input) => `quick-use:input:${encodeURIComponent(step.id)}:${encodeURIComponent(input.slot)}`));
  if (definition.blocks.some((block) => videoBlocks.has(block.candidateId) || block.candidateId.startsWith('quick-use:setting:'))) return null;
  const legacyTemplate = templateId === '5a24ca4b-9159-4eb1-b9f4-7c1a397c2600';
  const videoSeconds = videos.map((input) => {
    const asset = assets.find((item) => item.id === input.templateAssetId && item.asset_type === 'video');
    return asset ? asset.duration_seconds ?? (legacyTemplate ? 6.04 : 0) : 0;
  });
  const sourceSeconds = videoSeconds[videos.indexOf(source)];
  const referenceSeconds = videoSeconds.reduce((sum, seconds) => sum + seconds, 0);
  if (videoSeconds.some((seconds) => !Number.isFinite(seconds) || seconds < 2) || referenceSeconds > 15) return null;
  if (!Number.isFinite(sourceSeconds) || sourceSeconds < 4 || sourceSeconds > 15) return null;
  const duration = Number(step.parameters.duration ?? 5);
  if (!Number.isInteger(duration) || duration < 4 || duration > 15) return null;

  const isLegacyPrice = legacyTemplate && duration === 5 && quality === '480p' && referenceSeconds <= 7;
  const baseCredits = isLegacyPrice ? SEEDANCE_CREDITS : estimateSeedanceCredits(duration, referenceSeconds, quality as SeedanceQuality);
  const requiredCredits = priceSeedanceCredits(baseCredits, step.parameters.priceAdjustmentCredits);
  if (step.parameters.creemProductId) {
    if (!product || product.id !== step.parameters.creemProductId
      || product.priceCents !== step.parameters.cashPriceCents || product.credits < requiredCredits) return null;
    return { sku: product.id, billableSeconds: Math.max(5, Math.ceil(sourceSeconds)), credits: product.credits, priceCents: product.priceCents };
  }
  if (quality !== '480p' || videos.length !== 1) return null;
  if (isLegacyPrice && requiredCredits === DANCING_CATS_QUOTE.credits) return DANCING_CATS_QUOTE;

  const quote = quoteGenericVideo(sourceSeconds);
  return requiredCredits <= quote.credits ? quote : null;
}
