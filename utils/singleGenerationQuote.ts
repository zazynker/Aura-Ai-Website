import { genericVideoCashPriceCents } from './genericVideoTemplate.js';
import { estimateSeedanceCredits, priceSeedanceCredits, SEEDANCE_CREDITS } from './seedancePricing.js';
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
): SingleGenerationQuote | null {
  if (steps.length !== 1 || !definition) return null;
  const [step] = steps;
  if (step.capability !== 'video.seedance_reference' || (step.parameters.quality ?? '480p') !== '480p') return null;

  const videos = step.inputs.filter((input) => input.assetType === 'video');
  if (videos.length !== 1 || videos[0].slot !== 'source_video' || videos[0].source !== 'template_asset') return null;
  const videoBlock = `quick-use:input:${encodeURIComponent(step.id)}:${encodeURIComponent(videos[0].slot)}`;
  if (definition.blocks.some((block) => block.candidateId === videoBlock || block.candidateId.startsWith('quick-use:setting:'))) return null;

  const asset = assets.find((item) => item.id === videos[0].templateAssetId && item.asset_type === 'video');
  if (!asset) return null;
  const legacyTemplate = templateId === '5a24ca4b-9159-4eb1-b9f4-7c1a397c2600';
  const sourceSeconds = asset.duration_seconds ?? (legacyTemplate ? 6.04 : 0);
  if (!Number.isFinite(sourceSeconds) || sourceSeconds < 4 || sourceSeconds > 15) return null;
  const duration = Number(step.parameters.duration ?? 5);
  if (!Number.isInteger(duration) || duration < 4 || duration > 15) return null;

  const isLegacyPrice = legacyTemplate && duration === 5 && sourceSeconds <= 7;
  const baseCredits = isLegacyPrice ? SEEDANCE_CREDITS : estimateSeedanceCredits(duration, sourceSeconds);
  const requiredCredits = priceSeedanceCredits(baseCredits, step.parameters.priceAdjustmentCredits);
  if (isLegacyPrice && requiredCredits === DANCING_CATS_QUOTE.credits) return DANCING_CATS_QUOTE;

  const quote = quoteGenericVideo(sourceSeconds);
  return requiredCredits <= quote.credits ? quote : null;
}
