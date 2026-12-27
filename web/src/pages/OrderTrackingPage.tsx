import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, FastForward, MapPin, XCircle, RefreshCw } from 'lucide-react';
import { Navbar } from '../components/Navbar';
import { OrderTimeline } from '../components/OrderTimeline';
import { Skeleton } from '../components/Skeleton';
import { useToast } from '../context/ToastContext';
import { api } from '../lib/api';
import type { OrderView } from '../types';

export function OrderTrackingPage() {
  const { id } = useParams<{ id: string }>();
  const { showToast } = useToast();
  const [order, setOrder] = useState<OrderView | null>(null);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const data = await api.getOrder(id);
      setOrder(data);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Order not found');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => {
      void load();
    }, 5000);
    return () => clearInterval(timer);
  }, [load]);

  const handleAdvance = async () => {
    if (!order) return;
    setActing(true);
    try {
      const updated = await api.advanceOrder(order.id);
      setOrder(updated);
      showToast(`Order moved to ${updated.status.replace(/_/g, ' ')}`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Cannot advance order', 'error');
    } finally {
      setActing(false);
    }
  };

  const handleCancel = async () => {
    if (!order) return;
    setActing(true);
    try {
      const updated = await api.cancelOrder(order.id, 'Cancelled from order tracking page');
      setOrder(updated);
      showToast('Order cancelled', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Cannot cancel order', 'error');
    } finally {
      setActing(false);
    }
  };

  const canCancel = order && (order.status === 'PLACED' || order.status === 'ACCEPTED');
  const canAdvance = order && !['DELIVERED', 'CANCELLED'].includes(order.status);

  return (
    <div className="min-h-screen bg-neutral-50">
      <Navbar />
      <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6 space-y-6">
        <Link to="/orders" className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-600 hover:text-orange-600">
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to orders
        </Link>

        {loading ? (
          <Skeleton className="h-64 w-full" />
        ) : error || !order ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
            {error || 'Order not found'}
          </div>
        ) : (
          <div className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-xs space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-neutral-100 pb-4">
              <div>
                <p className="font-mono text-xs text-neutral-400">{order.id}</p>
                <h1 className="mt-1 text-xl font-extrabold text-neutral-900">{order.restaurantName}</h1>
                <p className="mt-1 flex items-center gap-1.5 text-xs text-neutral-500">
                  <MapPin className="h-3.5 w-3.5 text-orange-500" />
                  {order.deliveryAddress}
                </p>
              </div>
              <div className="text-right">
                <p className="text-xs text-neutral-500">Estimated Arrival</p>
                <p className="text-2xl font-extrabold text-orange-500">~{order.etaMinutes} min</p>
              </div>
            </div>

            <OrderTimeline status={order.status} events={order.events} />

            <div className="flex flex-wrap items-center gap-2.5 border-t border-neutral-100 pt-4">
              <button
                onClick={() => void load()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 px-3.5 py-2 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh
              </button>
              {canAdvance && (
                <button
                  onClick={() => void handleAdvance()}
                  disabled={acting}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-neutral-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-neutral-800 disabled:opacity-50 cursor-pointer"
                >
                  <FastForward className="h-3.5 w-3.5" />
                  Simulate Next Stage
                </button>
              )}
              {canCancel && (
                <button
                  onClick={() => void handleCancel()}
                  disabled={acting}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50 cursor-pointer"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  Cancel Order
                </button>
              )}
            </div>

            <div className="border-t border-neutral-100 pt-4 space-y-2">
              <p className="text-xs font-bold uppercase tracking-wider text-neutral-500">Order Summary</p>
              {order.items.map((item) => (
                <div key={item.dishId} className="flex justify-between text-sm">
                  <span className="text-neutral-700">
                    {item.quantity}× {item.dishName}
                  </span>
                  <span className="font-semibold text-neutral-900">₹{item.lineTotal}</span>
                </div>
              ))}
              <div className="flex justify-between border-t border-neutral-100 pt-2 text-xs text-neutral-500">
                <span>Subtotal</span>
                <span>₹{order.subtotal}</span>
              </div>
              <div className="flex justify-between text-xs text-neutral-500">
                <span>Delivery fee ({order.distanceKm.toFixed(1)} km)</span>
                <span>₹{order.deliveryFee}</span>
              </div>
              <div className="flex justify-between text-base font-extrabold text-neutral-900 pt-1">
                <span>Total Paid</span>
                <span>₹{order.totalAmount}</span>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
