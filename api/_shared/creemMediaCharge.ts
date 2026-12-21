import { createCreemBillingProvider } from './creemBilling.js';
import { findCreemGenerationWallet } from './creemWallet.js';
import { usableCreemKey } from './creemEnvironment.js';
import { screenGenerationIfConfigured } from './screenGeneration.js';

type Store = any;

export async function chargeMediaGeneration(
  store: Store,
  user: { id: string; email?: string; email_confirmed_at?: string | null },
  input: { requestId: string; prompt: string; credits: number; kind: string },
) {
  const key = process.env.CREEM_API_KEY;
  if (!usableCreemKey(key) || !user.email || !user.email_confirmed_at) throw new Error('CREEM_UNAVAILABLE');
  if (!Number.isSafeInteger(input.credits) || input.credits <= 0) throw new Error('INVALID_CREDITS');
  const provider = createCreemBillingProvider(key);
  const walletId = await findCreemGenerationWallet(provider, user.email);
  if (!walletId) throw new Error('INSUFFICIENT_CREDITS');
  const balance = await provider.balance(walletId);
  if (balance < input.credits) throw new Error('INSUFFICIENT_CREDITS');
  const moderation = await screenGenerationIfConfigured(input.prompt, `${user.id}:${input.kind}:${input.requestId}`);
  const { error: reserveError } = await store.from('creem_media_debits').insert({
    request_id: input.requestId, user_id: user.id, wallet_id: walletId,
    moderation_id: moderation.id, credits: input.credits, status: 'pending',
  });
  if (reserveError) throw new Error(reserveError.code === '23505' ? 'GENERATION_ALREADY_STARTED' : 'SETTLEMENT_UNAVAILABLE');
  let debitId: string | undefined;
  try {
    debitId = await provider.debit({
      walletId, amount: input.credits, reference: `${input.kind}:${input.requestId}`,
      idempotencyKey: `gen_${input.requestId}`, moderationId: moderation.id,
    });
    const { error } = await store.from('creem_media_debits').update({ debit_id: debitId, status: 'debited' })
      .eq('request_id', input.requestId).eq('user_id', user.id);
    if (error) throw error;
  } catch (error) {
    if (debitId) await provider.reverse({ walletId, transactionId: debitId });
    throw error;
  }
  return { walletId, debitId, credits: input.credits, balance: balance - input.credits };
}

export async function finishMediaGeneration(store: Store, userId: string, requestId: string, success: boolean) {
  const { data: charge, error } = await store.from('creem_media_debits')
    .select('wallet_id,debit_id,credits,status').eq('request_id', requestId).eq('user_id', userId).maybeSingle();
  if (error || !charge?.debit_id) throw new Error('SETTLEMENT_UNAVAILABLE');
  if (charge.status === 'completed' && !success) throw new Error('GENERATION_ALREADY_COMPLETED');
  if (charge.status === 'reversed' && success) throw new Error('GENERATION_ALREADY_REVERSED');
  const key = process.env.CREEM_API_KEY;
  if (!usableCreemKey(key)) throw new Error('CREEM_UNAVAILABLE');
  const provider = createCreemBillingProvider(key);
  if (!success && charge.status !== 'reversed') await provider.reverse({ walletId: charge.wallet_id, transactionId: charge.debit_id });
  const status = success ? 'completed' : 'reversed';
  const { error: saveError } = await store.from('creem_media_debits').update({ status })
    .eq('request_id', requestId).eq('user_id', userId);
  if (saveError) throw saveError;
  return { credits: success ? charge.credits : 0, debitId: charge.debit_id, balance: await provider.balance(charge.wallet_id) };
}
