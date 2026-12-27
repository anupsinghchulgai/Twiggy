import React, { useState } from 'react';
import { Save, ShieldCheck, KeyRound, Copy } from 'lucide-react';
import { Navbar } from '../components/Navbar';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { useToast } from '../context/ToastContext';
import { api } from '../lib/api';

const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'];
const ALLERGENS = ['peanut', 'tree_nut', 'dairy', 'egg', 'gluten', 'soy', 'shellfish'];

export function ProfilePage() {
  const { user, token, setUser } = useAuth();
  const { refreshCart } = useCart();
  const { showToast } = useToast();

  const [name, setName] = useState(user?.name || '');
  const [address, setAddress] = useState(user?.address || '');
  const [city, setCity] = useState(user?.city || 'Bengaluru');
  const [diet, setDiet] = useState(user?.diet || 'veg');
  const [allergens, setAllergens] = useState<string[]>(user?.allergens || []);
  const [defaultBudget, setDefaultBudget] = useState(user?.defaultBudget || 500);
  const [saving, setSaving] = useState(false);

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.updateProfile({
        name,
        address,
        city,
        diet,
        allergens,
        defaultBudget: Number(defaultBudget),
      });
      setUser(res.user);
      await refreshCart();
      showToast('Profile saved. Safety guardrails updated immediately.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update profile', 'error');
    } finally {
      setSaving(false);
    }
  };

  const copyToken = async () => {
    if (!token) return;
    await navigator.clipboard.writeText(token);
    showToast('Bearer token copied for MCP Inspector', 'info');
  };

  return (
    <div className="min-h-screen bg-neutral-50">
      <Navbar />
      <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6 space-y-6">
        <div>
          <h1 className="text-2xl font-extrabold text-neutral-900">Your Dining Profile</h1>
          <p className="mt-1 text-sm text-neutral-500">
            Genie, the Commerce API, and the MCP server all enforce these preferences directly.
          </p>
        </div>

        <form onSubmit={handleSave} className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-xs space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-neutral-700">Name</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="w-full rounded-xl border border-neutral-300 px-3.5 py-2.5 text-sm outline-none focus:border-orange-500"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-neutral-700">Email</label>
              <input
                value={user?.email || ''}
                disabled
                className="w-full rounded-xl border border-neutral-200 bg-neutral-100 px-3.5 py-2.5 text-sm text-neutral-500"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-neutral-700">City</label>
              <select
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full rounded-xl border border-neutral-300 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-orange-500"
              >
                {CITIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-neutral-700">Default Budget (₹)</label>
              <input
                type="number"
                min={50}
                max={50000}
                value={defaultBudget}
                onChange={(e) => setDefaultBudget(Number(e.target.value))}
                className="w-full rounded-xl border border-neutral-300 px-3.5 py-2.5 text-sm outline-none focus:border-orange-500"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-neutral-700">Delivery Address</label>
            <input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              required
              className="w-full rounded-xl border border-neutral-300 px-3.5 py-2.5 text-sm outline-none focus:border-orange-500"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-neutral-700">Dietary Preference</label>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {[
                { id: 'veg', label: 'Vegetarian' },
                { id: 'jain', label: 'Jain' },
                { id: 'eggetarian', label: 'Eggetarian' },
                { id: 'nonveg', label: 'Non-Veg' },
              ].map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setDiet(d.id as typeof diet)}
                  className={`rounded-xl border px-3 py-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                    diet === d.id
                      ? 'border-orange-500 bg-orange-50 text-orange-700'
                      : 'border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-50'
                  }`}
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-neutral-700">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              Hard-Blocked Allergens
            </label>
            <div className="flex flex-wrap gap-2">
              {ALLERGENS.map((a) => {
                const active = allergens.includes(a);
                return (
                  <button
                    key={a}
                    type="button"
                    onClick={() => toggleAllergen(a)}
                    className={`rounded-full border px-3.5 py-1.5 text-xs font-medium capitalize transition-colors cursor-pointer ${
                      active
                        ? 'border-red-500 bg-red-500 text-white'
                        : 'border-neutral-300 bg-white text-neutral-700 hover:border-red-300'
                    }`}
                  >
                    {a.replace('_', ' ')}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-orange-500 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-orange-600 disabled:opacity-60 cursor-pointer"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Saving…' : 'Save Preferences'}
            </button>
          </div>
        </form>

        <div className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-xs space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-orange-500" />
              <h2 className="text-sm font-bold text-neutral-900">MCP Bearer Token</h2>
            </div>
            <button
              onClick={() => void copyToken()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 px-3 py-1.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5" />
              Copy Token
            </button>
          </div>
          <p className="text-xs text-neutral-500">
            Use this JWT as the <code className="rounded bg-neutral-100 px-1 py-0.5 font-mono">Authorization: Bearer &lt;token&gt;</code> header in MCP Inspector against <code className="rounded bg-neutral-100 px-1 py-0.5 font-mono">/mcp</code>.
          </p>
        </div>
      </main>
    </div>
  );
}
