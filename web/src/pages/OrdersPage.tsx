import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Package, ChevronRight, Clock } from 'lucide-react';
import { Navbar } from '../components/Navbar';
import { Skeleton } from '../components/Skeleton';
import { api } from '../lib/api';
import type { OrderView } from '../types';

const STATUS_STYLE: Record<string, string> = {
  PLACED: 'bg-blue-50 text-blue-700 border-blue-200',
  ACCEPTED: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  PREPARING: 'bg-amber-50 text-amber-700 border-amber-200',
  OUT_FOR_DELIVERY: 'bg-orange-50 text-orange-700 border-orange-200',
  DELIVERED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  CANCELLED: 'bg-red-50 text-red-700 border-red-200',
};

export function OrdersPage() {
  const [orders, setOrders] = useState<OrderView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .listOrders()
      .then((res) => setOrders(res.orders))
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load orders'))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="min-h-screen bg-neutral-50">
      <Navbar />
      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
        <div className="mb-6 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-extrabold text-neutral-900">Order History</h1>
            <p className="mt-1 text-sm text-neutral-500">Track active deliveries or review past orders.</p>
          </div>
          <Link
            to="/chat"
            className="rounded-xl bg-orange-500 px-4 py-2 text-xs font-bold text-white hover:bg-orange-600 transition-colors"
          >
            Order with Genie
          </Link>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700">
            {error}
          </div>
        )}

        {loading ? (
          <div className="space-y-3">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        ) : orders.length === 0 ? (
          <div className="rounded-2xl border border-neutral-200 bg-white p-12 text-center">
            <Package className="mx-auto h-10 w-10 text-neutral-300" />
            <h2 className="mt-3 text-sm font-bold text-neutral-800">No orders yet</h2>
            <p className="mt-1 text-xs text-neutral-500">Start a conversation with Genie to place your first order.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {orders.map((order) => (
              <Link
                key={order.id}
                to={`/orders/${order.id}`}
                className="flex items-center justify-between gap-4 rounded-2xl border border-neutral-200 bg-white p-5 transition-all hover:border-orange-200 hover:shadow-sm"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-neutral-900">{order.restaurantName}</span>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                        STATUS_STYLE[order.status] || 'bg-neutral-100 text-neutral-700'
                      }`}
                    >
                      {order.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <p className="text-xs text-neutral-500 truncate">
                    {order.items.map((i) => `${i.quantity}× ${i.dishName}`).join(', ')}
                  </p>
                  <div className="flex items-center gap-3 text-[11px] text-neutral-400">
                    <span className="font-mono">{order.id}</span>
                    <span className="flex items-center gap-1">
                      <Clock className="h-3 w-3" />~{order.etaMinutes} min
                    </span>
                    <span>{new Date(order.createdAt).toLocaleString()}</span>
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-base font-extrabold text-neutral-900">₹{order.totalAmount}</span>
                  <ChevronRight className="h-5 w-5 text-neutral-400" />
                </div>
              </Link>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
