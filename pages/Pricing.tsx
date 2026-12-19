import { Link } from 'react-router-dom';

export const Pricing = () => (
  <main className="min-h-screen bg-slate-50 dark:bg-slate-900 pt-24 pb-16 px-4">
    <div className="max-w-3xl mx-auto space-y-8 text-slate-700 dark:text-slate-300">
      <header className="text-center"><h1 className="text-4xl font-bold text-slate-900 dark:text-white">Plans & pricing</h1><p className="mt-4">Create AI videos with guided templates. Review each template’s inputs and estimated credits before generation.</p></header>
      <section className="glass-panel rounded-2xl p-7 space-y-3"><h2 className="text-2xl font-semibold text-slate-900 dark:text-white">Free access</h2><p className="text-3xl font-bold">$0</p><p>Browse templates and use any credits already available in your account. Credit cost depends on the selected template and is shown before you submit a job. Image tools are also available.</p><Link to="/" className="inline-block rounded-xl bg-purple-600 px-5 py-3 text-white">Explore templates</Link></section>
      <section className="rounded-2xl border border-amber-300 bg-amber-50 p-7 dark:bg-amber-950/20 space-y-3"><h2 className="text-xl font-semibold text-slate-900 dark:text-white">New purchases temporarily unavailable</h2><p>We are changing payment providers. Previous Pro subscriptions, credit packs and single-generation checkout are not available for new purchases while this work is in progress. We will display each offer’s current price, billing cycle and included benefits here before reopening checkout.</p><p>If you already paid or have credits, contact <a href="mailto:fangyifan0924@gmail.com" className="text-purple-600">fangyifan0924@gmail.com</a> for account or billing help.</p></section>
      <p className="text-sm">See our <Link to="/credit-rules" className="text-purple-600">Billing Policy</Link> and <Link to="/terms" className="text-purple-600">Terms of Service</Link>.</p>
    </div>
  </main>
);
