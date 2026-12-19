import { Link } from 'react-router-dom';

const packs = [
  { credits: '500', price: '$7' },
  { credits: '1,000', price: '$12' },
  { credits: '2,000', price: '$22' },
];

export const Pricing = () => (
  <main className="min-h-screen bg-slate-50 dark:bg-slate-900 pt-24 pb-16 px-4">
    <div className="max-w-3xl mx-auto space-y-8 text-slate-700 dark:text-slate-300">
      <header className="text-center"><h1 className="text-4xl font-bold text-slate-900 dark:text-white">Plans & pricing</h1><p className="mt-4">Choose credits or pay once for an eligible video template. No subscription is required for a single generation.</p></header>
      <section className="rounded-2xl border border-amber-300 bg-amber-50 p-6 dark:bg-amber-950/20"><h2 className="font-semibold text-slate-900 dark:text-white">Checkout is temporarily unavailable</h2><p className="mt-2">These are our intended prices while we complete the payment-provider change. No new purchase can be made yet. We will confirm the final price, currency, taxes and terms at checkout before reopening payment.</p></section>
      <section className="glass-panel rounded-2xl p-7 space-y-3"><h2 className="text-2xl font-semibold text-slate-900 dark:text-white">Free access · $0</h2><p>Browse templates and use any credits already available in your account. The credit cost is shown before generation.</p><Link to="/" className="inline-block rounded-xl bg-purple-600 px-5 py-3 text-white">Explore templates</Link></section>
      <section className="glass-panel rounded-2xl p-7 space-y-3"><h2 className="text-2xl font-semibold text-slate-900 dark:text-white">Single video generation · one-time payment</h2><p>Pay once for one eligible template run. No automatic renewal and no subscription required.</p><div className="grid grid-cols-1 sm:grid-cols-3 gap-3">{[[5, '$1.99'], [10, '$2.99'], [15, '$3.99']].map(([seconds, price]) => <div key={seconds} className="rounded-xl border border-slate-200 dark:border-slate-700 p-4"><p className="font-semibold">{seconds}s video</p><p className="text-2xl font-bold text-slate-900 dark:text-white">{price}</p></div>)}</div><p className="text-sm">These examples apply to the standard 480p video-edit template, priced by input length rounded up to whole seconds: $1.99 for up to 5s, then $0.20 per additional second. Other templates and settings may use different prices; the exact one-time price must be shown before checkout. See our <Link to="/credit-rules" className="text-purple-600">Billing Policy</Link> for failed jobs.</p></section>
      <section className="glass-panel rounded-2xl p-7 space-y-3"><h2 className="text-2xl font-semibold text-slate-900 dark:text-white">One-time credit packs</h2><p>Credits can be used for eligible image and video generations. No automatic renewal.</p><div className="grid grid-cols-1 sm:grid-cols-3 gap-3">{packs.map(pack => <div key={pack.credits} className="rounded-xl border border-slate-200 dark:border-slate-700 p-4"><p className="font-semibold">{pack.credits} credits</p><p className="text-2xl font-bold text-slate-900 dark:text-white">{pack.price}</p></div>)}</div></section>
      <section className="glass-panel rounded-2xl p-7 space-y-3"><h2 className="text-2xl font-semibold text-slate-900 dark:text-white">Previous Pro subscription prices</h2><p>Pro is not currently available for new subscriptions. The previous offers were $29 billed monthly or $238.80 billed annually, with 3,000 credits per month. These are historical terms, not a current offer; any future subscription will be described separately before purchase.</p></section>
      <section className="glass-panel rounded-2xl p-7 space-y-3"><h2 className="text-2xl font-semibold text-slate-900 dark:text-white">Previous new-user gift prices</h2><p>Welcome gifts are not currently available. The previous one-time options were 120 credits for $1.99, 250 credits for $2.99, or 600 credits for $5.99. We will show eligibility and final terms if this offer returns.</p></section>
      <p className="text-sm">Questions about an existing purchase? Email <a href="mailto:fangyifan0924@gmail.com" className="text-purple-600">fangyifan0924@gmail.com</a>. Read our <Link to="/terms" className="text-purple-600">Terms of Service</Link> and <Link to="/acceptable-use" className="text-purple-600">Acceptable Use Policy</Link>.</p>
    </div>
  </main>
);
