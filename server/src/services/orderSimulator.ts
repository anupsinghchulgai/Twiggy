import { OrderStatus } from '@prisma/client';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { NEXT_SIMULATED_STATUS } from './orderService.js';

const STATUS_NOTES: Record<OrderStatus, string> = {
  PLACED: 'Order received.',
  ACCEPTED: 'Restaurant confirmed your order (auto-simulator).',
  PREPARING: 'Chef is preparing your order (auto-simulator).',
  OUT_FOR_DELIVERY: 'Delivery partner is on the way (auto-simulator).',
  DELIVERED: 'Order delivered (auto-simulator).',
  CANCELLED: 'Order cancelled.',
};

let simulatorTimer: NodeJS.Timeout | null = null;

export function startOrderSimulator(): void {
  const intervalSeconds = config.ORDER_SIMULATOR_INTERVAL_SECONDS;
  if (intervalSeconds <= 0 || simulatorTimer) {
    return;
  }

  simulatorTimer = setInterval(async () => {
    try {
      const cutoff = new Date(Date.now() - intervalSeconds * 1000);
      const activeOrders = await prisma.order.findMany({
        where: {
          status: {
            in: [
              OrderStatus.PLACED,
              OrderStatus.ACCEPTED,
              OrderStatus.PREPARING,
              OrderStatus.OUT_FOR_DELIVERY,
            ],
          },
          statusUpdatedAt: { lte: cutoff },
        },
        take: 25,
      });

      for (const order of activeOrders) {
        const nextStatus = NEXT_SIMULATED_STATUS[order.status];
        if (!nextStatus) continue;
        await prisma.order.update({
          where: { id: order.id },
          data: {
            status: nextStatus,
            statusUpdatedAt: new Date(),
            events: {
              create: {
                status: nextStatus,
                note: STATUS_NOTES[nextStatus],
              },
            },
          },
        });
      }
    } catch (err) {
      console.error('[OrderSimulator] tick error:', err);
    }
  }, Math.max(5000, intervalSeconds * 1000));

  simulatorTimer.unref?.();
  console.log(`[OrderSimulator] Running every ${intervalSeconds}s.`);
}

export function stopOrderSimulator(): void {
  if (simulatorTimer) {
    clearInterval(simulatorTimer);
    simulatorTimer = null;
  }
}
