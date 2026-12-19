import { createCreemComplianceProvider } from './creemCompliance';
import { ModerationRejectedError, requireApprovedPrompt, type ModerationResult } from './generationCompliance';

/** Review-only preview gate. A moderation result alone does not authorize paid checkout. */
export async function screenGenerationIfConfigured(prompt: string, externalId: string): Promise<ModerationResult | null> {
  const key = process.env.CREEM_API_KEY;
  if (!key) return null;
  return requireApprovedPrompt(createCreemComplianceProvider(key), { prompt, externalId });
}

export function moderationFailure(error: unknown): { code: string; message: string } {
  return error instanceof ModerationRejectedError
    ? { code: 'CONTENT_REJECTED', message: error.message }
    : { code: 'MODERATION_UNAVAILABLE', message: 'Content review is unavailable. No generation was started or charged.' };
}
