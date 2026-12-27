import { useState } from 'react';
import { ShieldCheck, AlertTriangle, Clock, MapPin, X, Lock } from 'lucide-react';
import type { OrderPreview } from '../types';

export function ConfirmationModal({
  preview,
  submitting,
  onCancel,
  onConfirm,
}: {
  preview: OrderPreview;
  submitting: boolean;
  onCancel: () => void;
  onConfirm: (opts: { highValueApproved: boolean; budgetOverrideApproved: boolean }) => void;
}) {
  const [highValueChecked, setHighValueChecked] = useState(false);
  const [budgetChecked, setBudgetChecked] = useState(false);

  const canConfirm =
    (!preview.requiresHighValueApproval || highValueChecked) &&
    (!preview.exceedsDefaultBudget || preview.requiresHighValueApproval || budgetChecked);

  const expiresDate = new Date(preview.expiresAt);
  const remainingSec = Math.max(0, Math.round((expiresDate.getTime() - Date.now()) / 1000));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-neutral-200 overflow-hidden">
        <div className="flex items-center justify-between border-b border-neutral-200 bg-neutral-900 px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-orange-500">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold">Confirm Your Order</h3>
              <p className="text-[11px] text-neutral-300">Server-verified preview · Single-use token</p>
            </div>
          </div>
          <button onClick={onCancel} className="text-neutral-400 hover:text-white cursor-pointer">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto scrollbar-thin">
          <div className="flex items-center justify-between rounded-xl bg-orange-50 border border-orange-100 px-3.5 py-2.5 text-xs">
            <div>
              <p className="font-bold text-neutral-900">{preview.cart.restaurant?.name}</p>
              <p className="text-neutral-600 flex items-center gap-1 mt-0.5">
                <MapPin className="h-3.5 w-3.5 text-orange-500" />
                {preview.deliveryAddress}
              </p>
            </div>
            <div className="text-right">
              <p className="font-semibold text-orange-700 flex items-center gap-1 justify-end">
                <Clock className="h-3.5 w-3.5" />~{preview.cart.etaMinutes} min
              </p>
              <p className="text-[11px] text-neutral-500">Expires in ~{remainingSec}s</p>
            </div>
          </div>

          <div className="divide-y divide-neutral-100 rounded-xl border border-neutral-200">
            {preview.cart.items.map((item) => (
              <div key={item.dishId} className="flex items-center justify-between px-3.5 py-2.5 text-xs">
                <div>
                  <span className="font-semibold text-neutral-900">
                    {item.quantity}× {item.name}
                  </span>
                  <span className="ml-2 text-neutral-400">₹{item.unitPrice}</span>
                </div>
                <span className="font-bold text-neutral-900">₹{item.lineTotal}</span>
              </div>
            ))}
          </div>

          <div className="space-y-1.5 text-xs border-t border-neutral-200 pt-3">
            <div className="flex justify-between text-neutral-600">
              <span>Subtotal</span>
              <span>₹{preview.cart.subtotal}</span>
            </div>
            <div className="flex justify-between text-neutral-600">
              <span>Delivery fee ({preview.cart.distanceKm?.toFixed(1)} km)</span>
              <span>₹{preview.cart.deliveryFee}</span>
            </div>
            <div className="flex justify-between text-base font-extrabold text-neutral-900 pt-1">
              <span>Total Payable</span>
              <span>₹{preview.cart.totalAmount}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-lg bg-neutral-50 border border-neutral-200 px-3 py-2 text-[11px] text-neutral-600">
            <Lock className="h-3.5 w-3.5 text-neutral-400 shrink-0" />
            <span className="truncate font-mono">{preview.confirmationId}</span>
          </div>

          {preview.exceedsDefaultBudget && !preview.requiresHighValueApproval && (
            <label className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 cursor-pointer">
              <input
                type="checkbox"
                checked={budgetChecked}
                onChange={(e) => setBudgetChecked(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-orange-500"
              />
              <span>
                <strong>Budget override required:</strong> This total (₹{preview.cart.totalAmount}) exceeds your default budget of ₹{preview.userDefaultBudget}. I explicitly approve exceeding my budget.
              </span>
            </label>
          )}

          {preview.requiresHighValueApproval && (
            <label className="flex items-start gap-2.5 rounded-xl border border-red-300 bg-red-50 p-3 text-xs text-red-900 cursor-pointer">
              <input
                type="checkbox"
                checked={highValueChecked}
                onChange={(e) => {
                  setHighValueChecked(e.target.checked);
                  setBudgetChecked(e.target.checked);
                }}
                className="mt-0.5 h-4 w-4 accent-red-600"
              />
              <div className="space-y-0.5">
                <p className="font-bold flex items-center gap-1">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  High-value approval required (&gt; ₹{preview.highValueThreshold})
                </p>
                <p>
                  This order totals <strong>₹{preview.cart.totalAmount}</strong>. I explicitly approve placing this high-value order.
                </p>
              </div>
            </label>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-neutral-200 bg-neutral-50 px-5 py-3.5">
          <button
            onClick={onCancel}
            disabled={submitting}
            className="rounded-xl border border-neutral-300 bg-white px-4 py-2 text-xs font-semibold text-neutral-700 hover:bg-neutral-100 cursor-pointer"
          >
            Cancel
          </button>
          <button
            onClick={() =>
              onConfirm({
                highValueApproved: highValueChecked,
                budgetOverrideApproved: budgetChecked || highValueChecked,
              })
            }
            disabled={!canConfirm || submitting}
            className="rounded-xl bg-orange-500 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-orange-600 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            {submitting ? 'Placing Order…' : `Confirm & Place Order (₹${preview.cart.totalAmount})`}
          </button>
        </div>
      </div>
    </div>
  );
}
