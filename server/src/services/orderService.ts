import crypto from 'node:crypto';
import { OrderStatus, type Prisma, type User } from '@prisma/client';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { calculateDeliveryEstimate, resolveUserCoords } from '../domain/eta.js';
import { evaluateDishSafety } from '../domain/safety.js';
import { AppError } from '../middleware/error.js';
import { viewCart, type CartView } from './cartService.js';

export const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PLACED: [OrderStatus.ACCEPTED, OrderStatus.CANCELLED],
  ACCEPTED: [OrderStatus.PREPARING, OrderStatus.CANCELLED],
  PREPARING: [OrderStatus.OUT_FOR_DELIVERY],
  OUT_FOR_DELIVERY: [OrderStatus.DELIVERED],
  DELIVERED: [],
  CANCELLED: [],
};

export const NEXT_SIMULATED_STATUS: Partial<Record<OrderStatus, OrderStatus>> = {
  PLACED: OrderStatus.ACCEPTED,
  ACCEPTED: OrderStatus.PREPARING,
  PREPARING: OrderStatus.OUT_FOR_DELIVERY,
  OUT_FOR_DELIVERY: OrderStatus.DELIVERED,
};

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function generateConfirmationId(): string {
  return `cfg_${crypto.randomBytes(24).toString('base64url')}`;
}

function generateOrderId(): string {
  return `ORD-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

function computeCartFingerprint(
  userId: string,
  restaurantId: string,
  items: Array<{ dishId: string; quantity: number; unitPrice: number }>,
): string {
  const canonical = {
    userId,
    restaurantId,
    items: [...items]
      .map((i) => ({ dishId: i.dishId, quantity: i.quantity, unitPrice: i.unitPrice }))
      .sort((a, b) => a.dishId.localeCompare(b.dishId)),
  };
  return sha256(JSON.stringify(canonical));
}

function serializeOrder(
  order: Prisma.OrderGetPayload<{
    include: { restaurant: true; items: true; events: { orderBy: { createdAt: 'asc' } } };
  }>,
) {
  return {
    id: order.id,
    status: order.status,
    restaurantId: order.restaurantId,
    restaurantName: order.restaurant.name,
    deliveryAddress: order.deliveryAddress,
    subtotal: order.subtotal,
    deliveryFee: order.deliveryFee,
    totalAmount: order.totalAmount,
    etaMinutes: order.etaMinutes,
    distanceKm: order.distanceKm,
    highValueApproved: order.highValueApproved,
    createdAt: order.createdAt.toISOString(),
    statusUpdatedAt: order.statusUpdatedAt.toISOString(),
    cancelledAt: order.cancelledAt ? order.cancelledAt.toISOString() : null,
    items: order.items.map((item) => ({
      dishId: item.dishId,
      dishName: item.dishName,
      unitPrice: item.unitPrice,
      quantity: item.quantity,
      lineTotal: item.lineTotal,
    })),
    events: order.events.map((ev) => ({
      status: ev.status,
      note: ev.note,
      createdAt: ev.createdAt.toISOString(),
    })),
  };
}

export interface PreviewOrderResult {
  confirmationId: string;
  expiresAt: string;
  expiresInSeconds: number;
  cart: CartView;
  deliveryAddress: string;
  requiresHighValueApproval: boolean;
  highValueThreshold: number;
  exceedsDefaultBudget: boolean;
  userDefaultBudget: number;
  requiresExplicitConfirmation: true;
  safetyStatus: 'PASSED';
  message: string;
}

/**
 * Generates a cryptographically secure, server-stored, single-use, short-lived confirmation ID
 * bound to the authenticated user and an exact SHA-256 fingerprint of their current cart.
 */
export async function previewOrder(user: User): Promise<PreviewOrderResult> {
  const cart = await viewCart(user);

  if (!cart.restaurant || cart.items.length === 0) {
    throw new AppError('EMPTY_CART', 'Your cart is empty. Add items before previewing an order.', 400);
  }

  if (!cart.restaurant.isOpen) {
    throw new AppError(
      'RESTAURANT_CLOSED',
      `${cart.restaurant.name} is currently closed and cannot accept orders.`,
      400,
    );
  }

  // Re-verify safety of every single item
  const unsafe = cart.items.filter((i) => !i.safeForUser);
  if (unsafe.length > 0) {
    throw new AppError(
      'SAFETY_VIOLATION',
      unsafe.flatMap((i) => i.safetyViolations).join(' '),
      400,
      { items: unsafe.map((i) => ({ dishId: i.dishId, violations: i.safetyViolations })) },
    );
  }

  const confirmationId = generateConfirmationId();
  const tokenHash = sha256(confirmationId);
  const cartFingerprint = computeCartFingerprint(user.id, cart.restaurant.id, cart.items);
  const expiresAt = new Date(Date.now() + config.CONFIRMATION_TTL_SECONDS * 1000);
  const exceedsDefaultBudget = cart.totalAmount > user.defaultBudget;
  const requiresHighValueApproval = cart.totalAmount > config.HIGH_VALUE_APPROVAL_THRESHOLD;

  await prisma.orderConfirmation.create({
    data: {
      tokenHash,
      userId: user.id,
      restaurantId: cart.restaurant.id,
      cartFingerprint,
      cartSnapshotJson: cart as unknown as Prisma.InputJsonValue,
      subtotal: cart.subtotal,
      deliveryFee: cart.deliveryFee,
      totalAmount: cart.totalAmount,
      etaMinutes: cart.etaMinutes ?? 25,
      distanceKm: cart.distanceKm ?? 0,
      requiresHighValueApproval,
      expiresAt,
    },
  });

  const parts = [
    `Order preview ready for ${cart.restaurant.name}: ${cart.itemCount} item(s), total ₹${cart.totalAmount} (including ₹${cart.deliveryFee} delivery), ETA ~${cart.etaMinutes} min.`,
  ];
  if (exceedsDefaultBudget) {
    parts.push(
      `NOTE: This exceeds your default budget of ₹${user.defaultBudget} and requires explicit budget override approval.`,
    );
  }
  if (requiresHighValueApproval) {
    parts.push(
      `ADDITIONAL APPROVAL REQUIRED: Order exceeds ₹${config.HIGH_VALUE_APPROVAL_THRESHOLD}. Confirm explicitly to approve this high-value order.`,
    );
  }
  parts.push('Please confirm explicitly before placing the order.');

  return {
    confirmationId,
    expiresAt: expiresAt.toISOString(),
    expiresInSeconds: config.CONFIRMATION_TTL_SECONDS,
    cart,
    deliveryAddress: user.address,
    requiresHighValueApproval,
    highValueThreshold: config.HIGH_VALUE_APPROVAL_THRESHOLD,
    exceedsDefaultBudget,
    userDefaultBudget: user.defaultBudget,
    requiresExplicitConfirmation: true,
    safetyStatus: 'PASSED',
    message: parts.join(' '),
  };
}

/**
 * Places an order ONLY after verifying and atomically consuming a valid server-side confirmation ID.
 * Revalidates restaurant status, dietary rules, allergens, cart fingerprint, budget, and high-value approval.
 */
export async function placeOrder(
  user: User,
  input: {
    confirmationId: string;
    userConfirmed?: boolean;
    highValueApproved?: boolean;
    budgetOverrideApproved?: boolean;
  },
) {
  if (input.userConfirmed === false) {
    throw new AppError(
      'EXPLICIT_CONFIRMATION_REQUIRED',
      'Order was not placed because explicit user confirmation was not granted.',
      400,
    );
  }

  const rawId = input.confirmationId?.trim();
  if (!rawId) {
    throw new AppError('CONFIRMATION_REQUIRED', 'A valid confirmationId from preview_order is required.', 400);
  }

  const tokenHash = sha256(rawId);

  const createdOrder = await prisma.$transaction(async (tx) => {
    const confirmation = await tx.orderConfirmation.findUnique({
      where: { tokenHash },
    });

    if (!confirmation) {
      throw new AppError(
        'CONFIRMATION_INVALID',
        'Invalid confirmation ID. Call preview_order to obtain a valid confirmation.',
        400,
      );
    }

    if (confirmation.userId !== user.id) {
      throw new AppError(
        'CONFIRMATION_FORBIDDEN',
        'This confirmation ID does not belong to the authenticated user.',
        403,
      );
    }

    if (confirmation.consumedAt !== null) {
      throw new AppError(
        'CONFIRMATION_ALREADY_USED',
        'This confirmation ID has already been used. Call preview_order for a new confirmation.',
        409,
      );
    }

    if (confirmation.expiresAt.getTime() < Date.now()) {
      throw new AppError(
        'CONFIRMATION_EXPIRED',
        'This confirmation ID has expired. Call preview_order again to refresh your order preview.',
        400,
      );
    }

    // Re-read live cart inside the transaction
    const liveCartItems = await tx.cartItem.findMany({
      where: { userId: user.id },
      include: { dish: { include: { restaurant: true } } },
    });

    if (liveCartItems.length === 0) {
      throw new AppError('EMPTY_CART', 'Your cart is empty.', 400);
    }

    const restaurant = liveCartItems[0].dish.restaurant;
    if (restaurant.id !== confirmation.restaurantId) {
      throw new AppError(
        'CART_CHANGED',
        'Your cart restaurant changed after preview. Call preview_order again.',
        409,
      );
    }

    if (!restaurant.isOpen) {
      throw new AppError(
        'RESTAURANT_CLOSED',
        `${restaurant.name} is now closed and cannot accept orders.`,
        400,
      );
    }

    const liveItems = liveCartItems.map((ci) => ({
      dishId: ci.dish.id,
      dishName: ci.dish.name,
      unitPrice: ci.dish.price,
      quantity: ci.quantity,
      lineTotal: ci.dish.price * ci.quantity,
      prepMinutes: ci.dish.prepMinutes,
      dish: ci.dish,
    }));

    const liveFingerprint = computeCartFingerprint(user.id, restaurant.id, liveItems);
    if (liveFingerprint !== confirmation.cartFingerprint) {
      throw new AppError(
        'CART_CHANGED',
        'Your cart changed after preview_order. Please generate a fresh preview and confirm again.',
        409,
      );
    }

    // Full safety revalidation inside transaction
    for (const item of liveItems) {
      const safety = evaluateDishSafety(user, item.dish);
      if (!safety.safe) {
        throw new AppError(
          safety.violations[0].code,
          safety.violations.map((v) => v.message).join(' '),
          400,
        );
      }
    }

    const userCoords = resolveUserCoords(user);
    const maxPrep = Math.max(...liveItems.map((i) => i.prepMinutes));
    const estimate = calculateDeliveryEstimate(
      { lat: restaurant.lat, lng: restaurant.lng },
      userCoords,
      maxPrep,
    );
    const subtotal = liveItems.reduce((sum, i) => sum + i.lineTotal, 0);
    const totalAmount = subtotal + estimate.deliveryFee;

    // Enforce high-value > ₹2,000 approval in server business logic
    if (totalAmount > config.HIGH_VALUE_APPROVAL_THRESHOLD && !input.highValueApproved) {
      throw new AppError(
        'HIGH_VALUE_APPROVAL_REQUIRED',
        `Order total ₹${totalAmount} exceeds ₹${config.HIGH_VALUE_APPROVAL_THRESHOLD}. Explicit additional approval (highValueApproved: true) is required.`,
        400,
        { totalAmount, threshold: config.HIGH_VALUE_APPROVAL_THRESHOLD },
      );
    }

    // Enforce user's default budget unless explicitly approved
    if (totalAmount > user.defaultBudget && !input.budgetOverrideApproved && !input.highValueApproved) {
      throw new AppError(
        'BUDGET_EXCEEDED',
        `Order total ₹${totalAmount} exceeds your default budget of ₹${user.defaultBudget}. Explicit approval is required.`,
        400,
        { totalAmount, defaultBudget: user.defaultBudget },
      );
    }

    // Atomically consume the confirmation token (prevents concurrent replay)
    const consumeResult = await tx.orderConfirmation.updateMany({
      where: {
        id: confirmation.id,
        userId: user.id,
        consumedAt: null,
      },
      data: {
        consumedAt: new Date(),
      },
    });

    if (consumeResult.count !== 1) {
      throw new AppError(
        'CONFIRMATION_ALREADY_USED',
        'Confirmation ID was already consumed.',
        409,
      );
    }

    const orderId = generateOrderId();
    const now = new Date();

    const order = await tx.order.create({
      data: {
        id: orderId,
        userId: user.id,
        restaurantId: restaurant.id,
        status: OrderStatus.PLACED,
        subtotal,
        deliveryFee: estimate.deliveryFee,
        totalAmount,
        etaMinutes: estimate.etaMinutes,
        distanceKm: estimate.distanceKm,
        deliveryAddress: user.address,
        highValueApproved: Boolean(input.highValueApproved),
        confirmationHash: tokenHash,
        statusUpdatedAt: now,
        items: {
          create: liveItems.map((i) => ({
            dishId: i.dishId,
            dishName: i.dishName,
            unitPrice: i.unitPrice,
            quantity: i.quantity,
            lineTotal: i.lineTotal,
          })),
        },
        events: {
          create: {
            status: OrderStatus.PLACED,
            note: 'Order placed after verified user confirmation.',
          },
        },
      },
      include: {
        restaurant: true,
        items: true,
        events: { orderBy: { createdAt: 'asc' } },
      },
    });

    // Clear the user's cart
    await tx.cartItem.deleteMany({ where: { userId: user.id } });

    return order;
  });

  return serializeOrder(createdOrder);
}

export async function listUserOrders(user: User) {
  const orders = await prisma.order.findMany({
    where: { userId: user.id },
    include: {
      restaurant: true,
      items: true,
      events: { orderBy: { createdAt: 'asc' } },
    },
    orderBy: { createdAt: 'desc' },
  });
  return orders.map(serializeOrder);
}

export async function trackOrder(user: User, orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId.trim() },
    include: {
      restaurant: true,
      items: true,
      events: { orderBy: { createdAt: 'asc' } },
    },
  });

  if (!order) {
    throw new AppError('ORDER_NOT_FOUND', `Order "${orderId}" was not found.`, 404);
  }
  if (order.userId !== user.id) {
    throw new AppError('FORBIDDEN', 'You do not have access to this order.', 403);
  }

  return serializeOrder(order);
}

export async function cancelOrder(user: User, orderId: string, reason?: string) {
  const existing = await prisma.order.findUnique({
    where: { id: orderId.trim() },
  });

  if (!existing) {
    throw new AppError('ORDER_NOT_FOUND', `Order "${orderId}" was not found.`, 404);
  }
  if (existing.userId !== user.id) {
    throw new AppError('FORBIDDEN', 'You do not have access to this order.', 403);
  }

  if (existing.status === OrderStatus.CANCELLED) {
    throw new AppError('ORDER_ALREADY_CANCELLED', 'This order is already cancelled.', 409);
  }

  if (!ORDER_TRANSITIONS[existing.status].includes(OrderStatus.CANCELLED)) {
    throw new AppError(
      'CANNOT_CANCEL_ORDER',
      `Orders in status ${existing.status} can no longer be cancelled.`,
      400,
    );
  }

  const now = new Date();
  const updated = await prisma.order.update({
    where: { id: existing.id },
    data: {
      status: OrderStatus.CANCELLED,
      cancelledAt: now,
      statusUpdatedAt: now,
      events: {
        create: {
          status: OrderStatus.CANCELLED,
          note: reason?.trim() || 'Cancelled by customer.',
        },
      },
    },
    include: {
      restaurant: true,
      items: true,
      events: { orderBy: { createdAt: 'asc' } },
    },
  });

  return serializeOrder(updated);
}

const STATUS_NOTES: Record<OrderStatus, string> = {
  PLACED: 'Order received by Twiggy.',
  ACCEPTED: 'Restaurant accepted your order.',
  PREPARING: 'Kitchen is preparing your meal fresh.',
  OUT_FOR_DELIVERY: 'Delivery partner picked up your order and is on the way.',
  DELIVERED: 'Order delivered. Enjoy your meal!',
  CANCELLED: 'Order cancelled.',
};

export async function advanceOrderStatus(user: User, orderId: string) {
  const existing = await prisma.order.findUnique({ where: { id: orderId.trim() } });
  if (!existing) {
    throw new AppError('ORDER_NOT_FOUND', `Order "${orderId}" was not found.`, 404);
  }
  if (existing.userId !== user.id) {
    throw new AppError('FORBIDDEN', 'You do not have access to this order.', 403);
  }

  const nextStatus = NEXT_SIMULATED_STATUS[existing.status];
  if (!nextStatus) {
    throw new AppError(
      'TERMINAL_ORDER_STATUS',
      `Order is already in terminal status ${existing.status}.`,
      400,
    );
  }

  const updated = await prisma.order.update({
    where: { id: existing.id },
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
    include: {
      restaurant: true,
      items: true,
      events: { orderBy: { createdAt: 'asc' } },
    },
  });

  return serializeOrder(updated);
}
