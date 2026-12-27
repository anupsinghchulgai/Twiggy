import { Check, ClipboardCheck, ChefHat, Bike, Home, XCircle } from 'lucide-react';
import type { OrderEvent, OrderStatus } from '../types';

const STAGES: Array<{ status: OrderStatus; label: string; icon: typeof Check }> = [
  { status: 'PLACED', label: 'Placed', icon: ClipboardCheck },
  { status: 'ACCEPTED', label: 'Accepted', icon: Check },
  { status: 'PREPARING', label: 'Preparing', icon: ChefHat },
  { status: 'OUT_FOR_DELIVERY', label: 'On the way', icon: Bike },
  { status: 'DELIVERED', label: 'Delivered', icon: Home },
];

export function OrderTimeline({ status, events }: { status: OrderStatus; events: OrderEvent[] }) {
  if (status === 'CANCELLED') {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-4 flex items-center gap-3 text-red-900">
        <XCircle className="h-6 w-6 text-red-500 shrink-0" />
        <div>
          <p className="text-sm font-bold">Order Cancelled</p>
          <p className="text-xs text-red-700">
            {events.find((e) => e.status === 'CANCELLED')?.note || 'This order was cancelled.'}
          </p>
        </div>
      </div>
    );
  }

  const currentIndex = STAGES.findIndex((s) => s.status === status);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-5 gap-2">
        {STAGES.map((stage, idx) => {
          const Icon = stage.icon;
          const completed = idx <= currentIndex;
          const active = idx === currentIndex;
          return (
            <div key={stage.status} className="flex flex-col items-center text-center">
              <div
                className={`flex h-10 w-10 items-center justify-center rounded-full border-2 transition-all ${
                  active
                    ? 'border-orange-500 bg-orange-500 text-white shadow-md shadow-orange-200'
                    : completed
                      ? 'border-emerald-500 bg-emerald-500 text-white'
                      : 'border-neutral-200 bg-white text-neutral-400'
                }`}
              >
                <Icon className="h-4 w-4" />
              </div>
              <p
                className={`mt-2 text-[11px] font-semibold ${
                  active ? 'text-orange-600' : completed ? 'text-neutral-900' : 'text-neutral-400'
                }`}
              >
                {stage.label}
              </p>
            </div>
          );
        })}
      </div>

      {events.length > 0 && (
        <div className="rounded-xl border border-neutral-200 bg-neutral-50/70 p-4 space-y-2.5">
          <p className="text-xs font-bold text-neutral-700 uppercase tracking-wider">Activity Log</p>
          <div className="space-y-2">
            {[...events].reverse().map((ev, idx) => (
              <div key={idx} className="flex items-start justify-between gap-3 text-xs">
                <div>
                  <span className="font-semibold text-neutral-900">{ev.status.replace(/_/g, ' ')}</span>
                  {ev.note && <span className="ml-1.5 text-neutral-600">— {ev.note}</span>}
                </div>
                <span className="text-[11px] text-neutral-400 shrink-0">
                  {new Date(ev.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
