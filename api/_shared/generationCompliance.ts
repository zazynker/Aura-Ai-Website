/** Provider-neutral boundary for paid AI generation compliance.
 * Generation handlers should depend on this contract, not on a checkout SDK.
 */
export type ModerationDecision = 'allow' | 'flag' | 'deny';

export interface ModerationResult {
  provider: string;
  id: string;
  decision: ModerationDecision;
}

export interface GenerationComplianceProvider {
  screen(input: { prompt: string; externalId: string }): Promise<ModerationResult>;
  // Credit debit/reversal will be added with the checkout migration. A screened
  // prompt alone is not sufficient to enable Creem-paid generation.
}

export class ModerationUnavailableError extends Error {
  constructor() {
    super('Content review is unavailable. No generation was started or charged.');
    this.name = 'ModerationUnavailableError';
  }
}

export class ModerationRejectedError extends Error {
  constructor() {
    super('This request could not be processed. Please revise it and try again.');
    this.name = 'ModerationRejectedError';
  }
}

export async function requireApprovedPrompt(
  provider: GenerationComplianceProvider,
  input: { prompt: string; externalId: string },
): Promise<ModerationResult> {
  if (!input.prompt.trim() || !input.externalId.trim()) throw new ModerationUnavailableError();
  let result: ModerationResult;
  try {
    result = await provider.screen(input);
  } catch {
    throw new ModerationUnavailableError();
  }
  if (result.decision !== 'allow') throw new ModerationRejectedError();
  if (!result.id) throw new ModerationUnavailableError();
  return result;
}
