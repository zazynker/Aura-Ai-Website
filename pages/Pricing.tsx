import { useState } from 'react';
import { Check, Crown } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '../components/ui/Button';
import { useStore } from '../context/StoreContext';
import { CREDIT_PACK_OFFERS, type CreditPackSize } from '../utils/creditPackOffers';
import { supabase } from '../utils/supabase';

const checkoutEnabled = import.meta.env.VITE_CREEM_CHECKOUT_ENABLED === 'true';

const benefit = (label: string) => (
  <li key={label} className="flex items-start gap-3 text-sm text-slate-600 dark:text-slate-300">
    <Check className="mt-0.5 h-4 w-4 shrink-0 text-purple-500" aria-hidden="true" />
    <span>{label}</span>
  </li>
);

export const Pricing = () => {
  const navigate = useNavigate();
  const { user } = useStore();
  const [loadingOffer, setLoadingOffer] = useState<CreditPackSize | 'pro' | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  const beginCheckout = async (offer: CreditPackSize | 'pro') => {
    if (!checkoutEnabled || loadingOffer !== null) return;
    if (!user) {
      navigate('/login', { state: { from: '/pricing' } });
      return;
    }
    setLoadingOffer(offer);
    setCheckoutError(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error('Sign in before checkout.');
      const response = await fetch('/api/creem-billing', {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: offer === 'pro' ? 'pro' : 'pack', ...(offer === 'pro' ? {} : { credits: offer }), requestId: crypto.randomUUID() }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Checkout is unavailable.');
      const checkoutUrl = new URL(result.checkoutUrl);
      if (checkoutUrl.protocol !== 'https:' || !checkoutUrl.hostname.endsWith('.creem.io')) {
        throw new Error('The payment provider returned an invalid checkout link.');
      }
      window.location.assign(checkoutUrl.toString());
    } catch (error) {
      setCheckoutError(error instanceof Error ? error.message : 'Checkout is unavailable.');
      setLoadingOffer(null);
    }
  };

  return (
  <main className="min-h-screen px-4 pb-16 pt-24 text-slate-700 dark:text-slate-300">
    <header className="mx-auto mb-12 max-w-2xl text-center">
      <h1 className="text-4xl font-bold text-slate-900 dark:text-white">Choose your <span className="text-gradient">power</span></h1>
      <p className="mt-4 text-slate-500 dark:text-slate-400">Start free. Pay for one video, top up credits, or choose Pro.</p>
    </header>

    <div className="mx-auto grid max-w-6xl items-start gap-8 md:grid-cols-3">
      <section className="glass-panel flex flex-col rounded-2xl p-8">
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">Free</h2>
        <p className="mt-4 text-3xl font-bold text-slate-900 dark:text-white">$0</p>
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Explore before you spend.</p>
        <ul className="mb-8 mt-8 flex-1 space-y-4">
          {['Browse and preview templates', 'Create drafts in Builder', 'No subscription required'].map(benefit)}
        </ul>
        <Link to="/" className="inline-flex w-full items-center justify-center rounded-xl border border-slate-200 bg-white px-5 py-3 font-medium text-slate-900 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:hover:bg-slate-700">Explore templates</Link>
      </section>

      <section className="glass-panel relative flex flex-col rounded-2xl border border-purple-300 bg-purple-50/50 p-8 shadow-2xl shadow-purple-200/40 md:-translate-y-4 dark:border-purple-500/50 dark:bg-transparent dark:shadow-purple-900/20">
        <div className="absolute left-1/2 top-0 -translate-x-1/2 -translate-y-1/2 rounded-full bg-gradient-to-r from-purple-500 to-pink-500 px-4 py-1 text-xs font-bold uppercase tracking-wider text-white">Best value</div>
        <h2 className="flex items-center gap-2 text-xl font-bold text-slate-900 dark:text-white">Pro <Crown className="h-5 w-5 text-yellow-500" aria-hidden="true" /></h2>
        <p className="mt-4 text-3xl font-bold text-slate-900 dark:text-white">$29.90<span className="ml-1 text-sm font-normal text-slate-500">/month</span></p>
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Billed monthly · auto-renews until cancelled</p>
        <ul className="mb-8 mt-8 flex-1 space-y-4">
          {['3,300 AI generation credits each month', 'Use credits on eligible video generations'].map(benefit)}
        </ul>
        <Button variant="gradient" className="w-full" disabled={!checkoutEnabled || loadingOffer !== null} onClick={() => void beginCheckout('pro')}>{loadingOffer === 'pro' ? 'Opening…' : 'Choose Pro'}</Button>
        <p className="mt-3 text-center text-xs text-slate-500">Cancel future renewals any time.</p>
      </section>

      <section className="glass-panel flex flex-col rounded-2xl p-8">
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">Credit Packs</h2>
        <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">One-time top-ups. No automatic renewal.</p>
        <div className="mb-8 mt-8 flex-1 space-y-3">
          {CREDIT_PACK_OFFERS.map((pack) => (
            <div key={pack.credits} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-white/10 dark:bg-white/5">
              <span className="font-semibold text-slate-900 dark:text-white">{pack.credits.toLocaleString()} credits</span>
              <Button variant="secondary" size="sm" disabled={!checkoutEnabled || loadingOffer !== null} onClick={() => void beginCheckout(pack.credits)}>
                {loadingOffer === pack.credits ? 'Opening…' : `$${(pack.priceCents / 100).toFixed(2)}`}
              </Button>
            </div>
          ))}
        </div>
        <p className="text-xs text-slate-500">Credits are added to your generation wallet after payment.</p>
        {checkoutError && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">{checkoutError}</p>}
      </section>
    </div>

    <div className="mx-auto mt-10 max-w-3xl text-center text-sm text-slate-600 dark:text-slate-400">
      <p>Only need one video? Open a template and see its exact one-time price before checkout. For the standard 480p video edit, prices range from <strong>$1.99 for 5s</strong> to <strong>$3.99 for 15s</strong>, based on the uploaded video length.</p>
      <p className="mt-3">{checkoutEnabled ? 'Final price and applicable tax appear at checkout.' : 'Purchases are not open yet. Final price and applicable tax appear at checkout.'} See our <Link className="text-purple-600 dark:text-purple-400" to="/credit-rules">Billing Policy</Link> and <Link className="text-purple-600 dark:text-purple-400" to="/terms">Terms</Link>.</p>
    </div>
  </main>
  );
};
