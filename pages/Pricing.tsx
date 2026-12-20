import { Link } from 'react-router-dom';
import { quoteGenericVideo } from '../utils/singleGenerationQuote';

const singleVideoOffers = Array.from({ length: 11 }, (_, index) => quoteGenericVideo(index + 5));
const checkoutEnabled = import.meta.env.VITE_CREEM_CHECKOUT_ENABLED === 'true';

export const Pricing = () => (
  <main className="min-h-screen bg-slate-50 dark:bg-slate-900 pt-24 pb-16 px-4">
    <div className="max-w-3xl mx-auto space-y-8 text-slate-700 dark:text-slate-300">
      <header className="text-center"><h1 className="text-4xl font-bold text-slate-900 dark:text-white">Plans & pricing</h1><p className="mt-4">Pay once for an eligible video template. No subscription is required.</p></header>
      {!checkoutEnabled && <section className="rounded-2xl border border-amber-300 bg-amber-50 p-6 dark:bg-amber-950/20"><h2 className="font-semibold text-slate-900 dark:text-white">Checkout is temporarily unavailable</h2><p className="mt-2">These are our intended prices while we complete the payment-provider change. No new purchase can be made yet. We will confirm the final price, currency, taxes and terms at checkout before reopening payment.</p></section>}
      <section className="glass-panel rounded-2xl p-7 space-y-3"><h2 className="text-2xl font-semibold text-slate-900 dark:text-white">Free access · $0</h2><p>Browse templates and build drafts for free. Only credits in your Creem generation wallet can be spent on the currently offered video edit; the credit cost is shown before generation.</p><Link to="/" className="inline-block rounded-xl bg-purple-600 px-5 py-3 text-white">Explore templates</Link></section>
      <section className="glass-panel rounded-2xl p-7 space-y-3">
        <h2 className="text-2xl font-semibold text-slate-900 dark:text-white">Single video generation · one-time payment</h2>
        <p>Each purchase adds the exact AI generation credits needed for one standard 480p video-edit run to your generation wallet. If that wallet already has enough credits, no new purchase is needed. No subscription or automatic renewal.</p>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {singleVideoOffers.map((offer) => <div key={offer.sku} className="rounded-xl border border-slate-200 dark:border-slate-700 p-4">
            <p className="font-semibold">Up to {offer.billableSeconds}s input</p>
            <p className="text-2xl font-bold text-slate-900 dark:text-white">${(offer.priceCents / 100).toFixed(2)}</p>
            <p className="text-sm">{offer.credits} generation credits</p>
          </div>)}
        </div>
        <p className="text-sm">Input length is rounded up to whole seconds (4–15s supported). The final one-time price, currency and any applicable tax appear before you pay. Other templates and settings may use different prices. See our <Link to="/credit-rules" className="text-purple-600">Billing Policy</Link> for failed jobs.</p>
      </section>
      <p className="text-sm">New credit packs, welcome offers and Pro subscriptions are paused. Older Dogmilk AI credits are not part of the Creem generation wallet and cannot be spent on the currently offered video edit; contact support if you have an existing balance.</p>
      <p className="text-sm">Questions about an existing purchase? Email <a href="mailto:fangyifan0924@gmail.com" className="text-purple-600">fangyifan0924@gmail.com</a>. Read our <Link to="/terms" className="text-purple-600">Terms of Service</Link> and <Link to="/acceptable-use" className="text-purple-600">Acceptable Use Policy</Link>.</p>
    </div>
  </main>
);
