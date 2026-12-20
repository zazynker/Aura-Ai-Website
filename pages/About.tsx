import { Link } from 'react-router-dom';

const checkoutEnabled = import.meta.env.VITE_CREEM_CHECKOUT_ENABLED === 'true';

export const About = () => (
  <main className="min-h-screen bg-slate-50 dark:bg-slate-900 pt-24 pb-16 px-4">
    <div className="max-w-3xl mx-auto space-y-8 text-slate-700 dark:text-slate-300">
      <Link to="/" className="text-purple-600 dark:text-purple-400">← Back to Home</Link>
      <header><h1 className="text-4xl font-bold text-slate-900 dark:text-white">About Dogmilk AI</h1><p className="mt-3">Create AI videos from guided templates.</p></header>
      <section className="glass-panel rounded-2xl p-6 space-y-4">
        <p>Dogmilk AI is a creative tool for turning your own video clips and ideas into AI-generated videos. The currently offered generation flow is a one-time standard video edit: upload a 4–15 second video, review the exact price and credit cost, and {checkoutEnabled ? 'buy the required credits when needed' : 'generate when checkout becomes available'}.</p>
        <p>Other templates remain viewable, and Builder remains available for creating drafts. Image tools, other video modes, and generation from older templates are temporarily paused while their billing is updated. Results can vary and generation is not guaranteed to succeed on every attempt.</p>
        <p>Dogmilk AI is an independent interface that uses third-party AI model providers to process generation requests. We are not affiliated with or endorsed by those model providers.</p>
      </section>
      <section className="space-y-3"><h2 className="text-xl font-semibold text-slate-900 dark:text-white">Pricing and support</h2><p>Generation costs are displayed before you submit a job. Any optional paid offer shows its price and billing type before checkout. See <Link to="/pricing" className="text-purple-600">Plans</Link> and our <Link to="/credit-rules" className="text-purple-600">Billing Policy</Link> for current availability and help with failed generations.</p><p>Questions, billing issues or content reports: <a href="mailto:fangyifan0924@gmail.com" className="text-purple-600">fangyifan0924@gmail.com</a>.</p></section>
      <section className="space-y-3"><h2 className="text-xl font-semibold text-slate-900 dark:text-white">Responsible use</h2><p>NSFW, sexually suggestive, harmful and deceptive content is not allowed. Only upload materials you own or are permitted to use. See our <Link to="/acceptable-use" className="text-purple-600">Acceptable Use Policy</Link> and <Link to="/terms" className="text-purple-600">Terms of Service</Link>.</p></section>
      <div className="flex gap-5 text-sm"><Link to="/privacy" className="text-purple-600">Privacy Policy</Link><Link to="/terms" className="text-purple-600">Terms</Link></div>
    </div>
  </main>
);
