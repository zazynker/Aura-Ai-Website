import {
  ModerationUnavailableError,
  type GenerationComplianceProvider,
  type ModerationResult,
} from './generationCompliance.js';

/** Server-only Creem implementation. Never import this into browser code. */
export function createCreemComplianceProvider(apiKey: string | undefined): GenerationComplianceProvider {
  return {
    async screen({ prompt, externalId }): Promise<ModerationResult> {
      if (!apiKey || !/^creem_(?:test_)?/.test(apiKey)) throw new ModerationUnavailableError();
      const baseUrl = apiKey.startsWith('creem_test_')
        ? 'https://test-api.creem.io'
        : 'https://api.creem.io';
      let response: Response;
      try {
        response = await fetch(`${baseUrl}/v1/moderation/prompt`, {
          method: 'POST',
          headers: { 'x-api-key': apiKey, 'content-type': 'application/json' },
          body: JSON.stringify({ prompt, external_id: externalId }),
          signal: AbortSignal.timeout(5_000),
        });
      } catch {
        throw new ModerationUnavailableError();
      }
      if (!response.ok) throw new ModerationUnavailableError();
      const body: unknown = await response.json().catch(() => null);
      if (!body || typeof body !== 'object') throw new ModerationUnavailableError();
      const result = body as Record<string, unknown>;
      if (typeof result.id !== 'string' || !result.id) throw new ModerationUnavailableError();
      if (result.decision !== 'allow' && result.decision !== 'flag' && result.decision !== 'deny') {
        throw new ModerationUnavailableError();
      }
      return { provider: 'creem', id: result.id, decision: result.decision };
    },
  };
}
