/** Test credentials may only be used on a non-production Vercel deployment.
 * Production must use a live key so moderation and debits cannot silently
 * land in CREEM's sandbox ledger.
 */
export function usableCreemKey(key: string | undefined): key is string {
  if (!key || !/^creem_(?:test_)?[A-Za-z0-9_-]+$/.test(key)) return false;
  const isTestKey = key.startsWith('creem_test_');
  if (process.env.VERCEL_ENV === 'production') return !isTestKey;
  if (process.env.VERCEL_ENV === 'preview') return isTestKey;
  // Local development and tests may target either environment explicitly.
  return true;
}
