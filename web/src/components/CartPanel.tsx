import { ShoppingBag, Plus, Minus, Trash2, Clock, ShieldAlert, ShieldCheck, ArrowRight } from 'lucide-react';
import { useCart } from '../context/CartContext';

export function CartPanel({
  onPreviewOrder,
  previewLoading = false,
}: {
  onPreviewOrder: () => void;
  previewLoading?: boolean;
}) {
  const { cart, updateQty, removeItem, clearCart } = useCart();

  return (
    <div className="flex h-full flex-col bg-white">
      <div className="flex items-center justify-between border-b border-neutral-200 px-4 py-3.5">
        <div className="flex items-center gap-2">
          <ShoppingBag className="h-4 w-4 text-orange-500" />
          <h2 className="text-sm font-bold text-neutral-900">Live Cart</h2>
          {cart && cart.itemCount > 0 && (
            <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[11px] font-bold text-orange-700">
              {cart.itemCount}
            </span>
          )}
        </div>
        {cart && cart.items.length > 0 && (
          <button
            onClick={() => void clearCart()}
            className="text-xs font-medium text-neutral-500 hover:text-red-600 transition-colors cursor-pointer"
          >
            Clear
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-thin p-4">
        {!cart || cart.items.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-neutral-100 text-neutral-400">
              <ShoppingBag className="h-6 w-6" />
            </div>
            <p className="text-sm font-semibold text-neutral-800">Your cart is empty</p>
            <p className="mt-1 max-w-[200px] text-xs text-neutral-500">
              Ask Genie to find dishes matching your diet, allergens, and budget.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {cart.restaurant && (
              <div className="rounded-xl border border-neutral-200 bg-neutral-50/80 p-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-neutral-900">{cart.restaurant.name}</p>
                    <p className="text-[11px] text-neutral-500">{cart.restaurant.city}</p>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      cart.restaurant.isOpen
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-red-100 text-red-700'
                    }`}
                  >
                    {cart.restaurant.isOpen ? 'Open' : 'Closed'}
                  </span>
                </div>
                {cart.etaMinutes !== null && (
                  <div className="mt-2 flex items-center gap-1.5 text-[11px] font-medium text-neutral-600">
                    <Clock className="h-3.5 w-3.5 text-orange-500" />
                    <span>~{cart.etaMinutes} min ETA</span>
                    {cart.distanceKm !== null && (
                      <span className="text-neutral-400">· {cart.distanceKm.toFixed(1)} km</span>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="space-y-2.5">
              {cart.items.map((item) => (
                <div
                  key={item.dishId}
                  className="rounded-xl border border-neutral-200 bg-white p-3 shadow-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`inline-block h-2.5 w-2.5 rounded-sm border shrink-0 ${
                            item.vegType === 'veg'
                              ? 'border-emerald-600 bg-emerald-500'
                              : item.vegType === 'egg'
                                ? 'border-amber-500 bg-amber-400'
                                : 'border-red-600 bg-red-500'
                          }`}
                          title={item.vegType}
                        />
                        <p className="truncate text-xs font-semibold text-neutral-900">{item.name}</p>
                      </div>
                      <p className="mt-0.5 text-[11px] text-neutral-500">
                        {item.dishId} · ₹{item.unitPrice} each
                        {item.jainFriendly && ' · Jain'}
                      </p>
                    </div>
                    <button
                      onClick={() => void removeItem(item.dishId)}
                      className="text-neutral-400 hover:text-red-500 transition-colors cursor-pointer"
                      aria-label={`Remove ${item.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="mt-2.5 flex items-center justify-between">
                    <div className="inline-flex items-center rounded-lg border border-neutral-200 bg-neutral-50">
                      <button
                        onClick={() => void updateQty(item.dishId, item.quantity - 1)}
                        className="flex h-7 w-7 items-center justify-center text-neutral-600 hover:text-orange-600 cursor-pointer"
                        aria-label="Decrease quantity"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="min-w-[24px] text-center text-xs font-bold text-neutral-900">
                        {item.quantity}
                      </span>
                      <button
                        onClick={() => void updateQty(item.dishId, item.quantity + 1)}
                        className="flex h-7 w-7 items-center justify-center text-neutral-600 hover:text-orange-600 cursor-pointer"
                        aria-label="Increase quantity"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                    <span className="text-xs font-bold text-neutral-900">₹{item.lineTotal}</span>
                  </div>
                </div>
              ))}
            </div>

            {cart.warnings.length > 0 && (
              <div className="space-y-1.5 rounded-xl border border-amber-200 bg-amber-50 p-3">
                {cart.warnings.map((w, idx) => (
                  <div key={idx} className="flex items-start gap-2 text-[11px] text-amber-900 leading-snug">
                    <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-600 mt-0.5" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {cart && cart.items.length > 0 && (
        <div className="border-t border-neutral-200 bg-neutral-50/70 p-4 space-y-3">
          <div className="space-y-1.5 text-xs">
            <div className="flex justify-between text-neutral-600">
              <span>Subtotal</span>
              <span>₹{cart.subtotal}</span>
            </div>
            <div className="flex justify-between text-neutral-600">
              <span>Delivery fee</span>
              <span>₹{cart.deliveryFee}</span>
            </div>
            <div className="flex justify-between border-t border-neutral-200 pt-2 text-sm font-bold text-neutral-900">
              <span>Total</span>
              <span>₹{cart.totalAmount}</span>
            </div>
            <div className="flex items-center justify-between text-[11px] text-neutral-500">
              <span className="flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                Safety verified
              </span>
              <span className={cart.withinBudget ? 'text-emerald-600 font-medium' : 'text-amber-600 font-semibold'}>
                Budget: ₹{cart.userBudget}
              </span>
            </div>
          </div>

          <button
            onClick={onPreviewOrder}
            disabled={previewLoading}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-orange-500 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-orange-600 disabled:opacity-60 transition-colors cursor-pointer"
          >
            {previewLoading ? 'Generating Preview…' : 'Preview & Confirm Order'}
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}
