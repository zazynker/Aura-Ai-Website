import type { BillingProvider } from './billingProvider';

/** An account may not exist until the first checkout. Never trust a client-supplied ID. */
export async function findCreemGenerationWallet(provider: BillingProvider, verifiedEmail: string): Promise<string | null> {
  const customerId = await provider.findCustomerByEmail(verifiedEmail);
  return customerId ? provider.findGenerationWallet(customerId) : null;
}

export async function ensureCreemGenerationWallet(
  provider: BillingProvider,
  verifiedUser: { id: string; email: string },
): Promise<{ customerId: string; walletId: string }> {
  let customerId = await provider.findCustomerByEmail(verifiedUser.email);
  if (!customerId) customerId = await provider.createCustomer({ email: verifiedUser.email, externalId: verifiedUser.id });
  let walletId = await provider.findGenerationWallet(customerId);
  if (!walletId) {
    try { walletId = await provider.createGenerationWallet(customerId); }
    catch {
      // A concurrent checkout may have created the unique "generation" wallet.
      walletId = await provider.findGenerationWallet(customerId);
      if (!walletId) throw new Error('Generation wallet could not be created.');
    }
  }
  return { customerId, walletId };
}
