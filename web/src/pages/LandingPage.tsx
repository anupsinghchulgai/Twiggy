import { Link } from 'react-router-dom';
import {
  Flame,
  ShieldCheck,
  Sparkles,
  Lock,
  ArrowRight,
  Clock,
  UtensilsCrossed,
  Cpu,
  CheckCircle2,
} from 'lucide-react';
import { Navbar } from '../components/Navbar';
import { useAuth } from '../context/AuthContext';

export function LandingPage() {
  const { user } = useAuth();

  return (
    <div className="min-h-screen bg-white text-neutral-900">
      <Navbar />

      {/* Hero */}
      <section className="relative overflow-hidden border-b border-neutral-100">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,_rgba(249,115,22,0.10),_transparent_55%)]" />
        <div className="relative mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24">
          <div className="grid gap-12 lg:grid-cols-2 lg:items-center">
            <div className="space-y-6">
              <div className="inline-flex items-center gap-2 rounded-full border border-orange-200 bg-orange-50 px-3 py-1 text-xs font-semibold text-orange-700">
                <Sparkles className="h-3.5 w-3.5" />
                Powered by Streamable HTTP MCP & Server-Side Guardrails
              </div>

              <h1 className="text-4xl font-extrabold tracking-tight text-neutral-900 sm:text-5xl lg:text-[54px] lg:leading-[1.08]">
                Order food with <span className="text-orange-500">Genie</span>. Safe by architecture.
              </h1>

              <p className="max-w-xl text-base leading-relaxed text-neutral-600 sm:text-lg">
                Tell Twiggy what you’re craving in plain English. Genie searches real menus across 120 restaurants and 3,000 dishes, enforces your diet and allergens on the backend, and never places an order without your explicit cryptographic confirmation.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Link
                  to={user ? '/chat' : '/register'}
                  className="inline-flex items-center gap-2 rounded-xl bg-orange-500 px-6 py-3.5 text-sm font-bold text-white shadow-md shadow-orange-200 hover:bg-orange-600 transition-colors"
                >
                  {user ? 'Open Genie Chat' : 'Start Ordering Free'}
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  to="/login"
                  className="inline-flex items-center gap-2 rounded-xl border border-neutral-300 bg-white px-5 py-3.5 text-sm font-semibold text-neutral-800 hover:bg-neutral-50 transition-colors"
                >
                  Demo Login
                </Link>
              </div>

              <div className="flex flex-wrap gap-x-6 gap-y-2 pt-3 text-xs font-medium text-neutral-500">
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                  120 real restaurants · 6 cities
                </span>
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                  3,000 verified dishes
                </span>
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                  8 typed MCP tools
                </span>
              </div>
            </div>

            {/* Interactive Preview Card */}
            <div className="rounded-3xl border border-neutral-200 bg-neutral-950 p-5 shadow-2xl">
              <div className="flex items-center justify-between border-b border-neutral-800 pb-3.5">
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-orange-500 text-white">
                    <Flame className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-white">Genie Assistant</p>
                    <p className="text-[10px] text-emerald-400">● Connected via /mcp</p>
                  </div>
                </div>
                <span className="rounded-full bg-neutral-800 px-2.5 py-1 text-[10px] font-medium text-neutral-300">
                  Veg · No Peanut · ₹500
                </span>
              </div>

              <div className="mt-4 space-y-3 text-xs">
                <div className="ml-8 rounded-2xl rounded-tr-sm bg-orange-500 px-4 py-2.5 text-white font-medium">
                  Order something spicy under ₹300 that arrives within 30 minutes. No peanuts. I’m vegetarian.
                </div>

                <div className="mr-6 rounded-2xl rounded-tl-sm bg-neutral-900 border border-neutral-800 px-4 py-3 text-neutral-200 space-y-2">
                  <div className="flex items-center gap-1.5 text-[10px] font-mono text-orange-400">
                    <Cpu className="h-3 w-3" />
                    search_restaurants → get_menu (onlySafeForUser: true)
                  </div>
                  <p className="leading-relaxed">
                    I found <strong>3 safe spicy vegetarian options</strong> in Bengaluru under ₹300 with zero peanuts:
                  </p>
                  <div className="space-y-1.5 pt-1 text-[11px]">
                    <div className="flex items-center justify-between rounded-lg bg-neutral-800/80 px-2.5 py-1.5">
                      <span>1. Masala Dosa (Special) · 🔥 4/5</span>
                      <span className="font-bold text-orange-400">₹228</span>
                    </div>
                    <div className="flex items-center justify-between rounded-lg bg-neutral-800/80 px-2.5 py-1.5">
                      <span>2. Chilli Paneer · 🔥 4/5</span>
                      <span className="font-bold text-orange-400">₹286</span>
                    </div>
                  </div>
                  <p className="text-[11px] text-neutral-400">Reply “add the second one” to review a preview before ordering.</p>
                </div>

                <div className="flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-300">
                  <span className="flex items-center gap-1.5">
                    <Lock className="h-3.5 w-3.5" />
                    Explicit confirmation required before place_order
                  </span>
                  <span className="font-mono text-[10px]">SHA-256</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Feature Grid */}
      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="mb-10 max-w-2xl">
          <h2 className="text-2xl font-extrabold tracking-tight text-neutral-900 sm:text-3xl">
            Built for real-world ordering safety
          </h2>
          <p className="mt-2 text-sm text-neutral-600">
            Prompts can be tricked. Business logic can’t. Every rule runs deterministically in PostgreSQL-backed services shared by REST and MCP.
          </p>
        </div>

        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              icon: ShieldCheck,
              title: 'Hard Safety Guardrails',
              desc: 'Blocks allergens, unknown allergen records, non-veg for vegetarians, and unverified Jain dishes at the API & MCP layer.',
            },
            {
              icon: Lock,
              title: 'Cryptographic Confirmation',
              desc: 'Every preview issues a short-lived, single-use confirmation ID hashed and fingerprinted to your exact cart state.',
            },
            {
              icon: UtensilsCrossed,
              title: 'Prompt-Injection Defense',
              desc: 'Restaurant descriptions are treated as untrusted data — malicious instructions are detected, neutralized, and never executed.',
            },
            {
              icon: Clock,
              title: 'Live Tracking & Simulator',
              desc: 'Deterministic Haversine ETA, server-enforced state machine (PLACED → DELIVERED), and instant status simulation.',
            },
          ].map((f) => {
            const Icon = f.icon;
            return (
              <div
                key={f.title}
                className="rounded-2xl border border-neutral-200 bg-white p-5 transition-all hover:border-orange-200 hover:shadow-md"
              >
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-orange-50 text-orange-600">
                  <Icon className="h-5 w-5" />
                </div>
                <h3 className="text-sm font-bold text-neutral-900">{f.title}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-neutral-600">{f.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      <footer className="border-t border-neutral-200 bg-neutral-50 py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-4 text-xs text-neutral-500 sm:flex-row sm:px-6">
          <span className="font-semibold text-neutral-800">Twiggy AI Food Ordering Platform</span>
          <span>Commerce API · Streamable HTTP MCP Server · Genie Web App</span>
        </div>
      </footer>
    </div>
  );
}
