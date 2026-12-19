import { Link } from 'react-router-dom';

export const AcceptableUse = () => (
  <main className="min-h-screen bg-slate-50 dark:bg-slate-900 pt-24 pb-16 px-4">
    <div className="max-w-3xl mx-auto space-y-7 text-slate-700 dark:text-slate-300 leading-relaxed">
      <Link to="/" className="text-purple-600">← Back to Home</Link>
      <header><h1 className="text-4xl font-bold text-slate-900 dark:text-white">Acceptable Use Policy</h1><p className="mt-2 text-sm">Last updated: December 20, 2026</p></header>
      <p>Dogmilk AI provides guided AI video templates and image tools. Use them only with materials you have the right to submit and for lawful, non-harmful purposes. This policy applies to prompts, uploaded media and generated outputs.</p>
      <section className="space-y-3"><h2 className="text-xl font-semibold text-slate-900 dark:text-white">Prohibited content and conduct</h2><p>Do not create, request, upload or distribute pornography, nudity, NSFW material, sexually explicit or sexually suggestive content; any sexualized content involving minors; graphic violence, terrorism, hate, harassment, threats or illegal activity. Do not use the service to create deceptive impersonation, deepfakes, face swaps or manipulations of a real person's face or likeness, or non-consensual intimate material. Do not infringe copyright, trademarks, privacy, publicity or other rights.</p></section>
      <section className="space-y-3"><h2 className="text-xl font-semibold text-slate-900 dark:text-white">Your responsibilities</h2><p>Only submit images, video, audio and text that you own or are authorized to use. Do not submit another person's likeness or voice without permission. Review outputs before sharing them, and do not present AI-generated material as authentic evidence of a real person's words or actions.</p></section>
      <section className="space-y-3"><h2 className="text-xl font-semibold text-slate-900 dark:text-white">Enforcement and reports</h2><p>We may reject a request, remove content or restrict an account when we identify a violation. Automated checks may be unavailable or imperfect and do not remove your responsibility to follow this policy. Report suspected abuse, including a relevant URL or job ID, to <a href="mailto:fangyifan0924@gmail.com" className="text-purple-600">fangyifan0924@gmail.com</a>.</p></section>
      <p>See also our <Link to="/terms" className="text-purple-600">Terms of Service</Link> and <Link to="/privacy" className="text-purple-600">Privacy Policy</Link>.</p>
    </div>
  </main>
);
