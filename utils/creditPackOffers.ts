export const CREDIT_PACK_OFFERS = [
  { credits: 500, priceCents: 699, productEnv: 'CREEM_PRODUCT_PACK_500' },
  { credits: 1000, priceCents: 1299, productEnv: 'CREEM_PRODUCT_PACK_1000' },
  { credits: 1500, priceCents: 1799, productEnv: 'CREEM_PRODUCT_PACK_1500' },
] as const;

export type CreditPackSize = (typeof CREDIT_PACK_OFFERS)[number]['credits'];

export function findCreditPackOffer(credits: unknown) {
  return CREDIT_PACK_OFFERS.find((offer) => offer.credits === credits);
}
