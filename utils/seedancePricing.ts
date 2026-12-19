// EvoLink Seedance 2.0 Reference-to-Video, video-reference route, 480p.
// The 6.04s source is billed together with the 5s output. EvoLink's
// playground charged $0.626 (42.557 provider credits) for this exact setup.
// The merchant approved 123 Dogmilk AI credits on 2026-12-06. The original
// suggestion was ceil($0.626 x 195 credits/USD), following the site's shared
// cost-to-credit multiplier. Package and payment fees affect actual margin.
export const SEEDANCE_ESTIMATED_PROVIDER_COST_USD = 0.626;
export const SEEDANCE_CREDITS = 123;

export type SeedanceQuality = '480p' | '720p' | '1080p';

/** One-shot cash checkout follows the best-value $22 / 2,000-credit pack,
 * rounded up to a familiar .99 price. It is a suggestion, not a margin guarantee. */
export function suggestTemplateCashPriceCents(credits: number): number {
  return Math.max(199, Math.ceil(Math.max(1, credits) * 1.1 / 100) * 100 - 1);
}

export const suggestSeedanceCashPriceCents = suggestTemplateCashPriceCents;

export function estimateSeedanceProviderCostUsd(
  outputSeconds: number,
  referenceVideoSeconds: number,
  quality: SeedanceQuality = '480p',
): number {
  const rate = { '480p': 0.057, '720p': 0.121, '1080p': 0.302 }[quality];
  return (Math.max(referenceVideoSeconds, outputSeconds) + outputSeconds) * rate;
}

/** Standard Reference-to-Video with video input; EvoLink bills input plus output seconds. */
export function estimateSeedanceCredits(
  outputSeconds: number,
  referenceVideoSeconds: number,
  quality: SeedanceQuality = '480p',
): number {
  return Math.ceil(estimateSeedanceProviderCostUsd(outputSeconds, referenceVideoSeconds, quality) * 195 - 1e-9);
}

/** Admin adjustment is added to the duration-based quote, not a fixed price. */
export function priceSeedanceCredits(baseCredits: number, adjustment: unknown): number {
  const amount = typeof adjustment === 'number' && Number.isInteger(adjustment)
    && adjustment >= -1000 && adjustment <= 10000 ? adjustment : 0;
  return Math.max(1, baseCredits + amount);
}
