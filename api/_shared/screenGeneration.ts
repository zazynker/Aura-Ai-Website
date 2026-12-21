import { createCreemComplianceProvider } from './creemCompliance.js';
import { ModerationRejectedError, ModerationUnavailableError, requireApprovedPrompt, type ModerationResult } from './generationCompliance.js';
import { usableCreemKey } from './creemEnvironment.js';

/** Every generation path must fail closed when production moderation is unavailable. */
export async function screenGenerationIfConfigured(prompt: string, externalId: string): Promise<ModerationResult> {
  const key = process.env.CREEM_API_KEY;
  if (!usableCreemKey(key)) throw new ModerationUnavailableError();
  return requireApprovedPrompt(createCreemComplianceProvider(key), { prompt, externalId });
}

export function moderationFailure(error: unknown): { code: string; message: string } {
  return error instanceof ModerationRejectedError
    ? { code: 'CONTENT_REJECTED', message: error.message }
    : { code: 'MODERATION_UNAVAILABLE', message: 'Content review is unavailable. No generation was started or charged.' };
}
