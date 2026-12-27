import type { User } from '@prisma/client';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { calculateDeliveryEstimate, resolveUserCoords } from '../domain/eta.js';
import { evaluateDishSafety } from '../domain/safety.js';
import { AppError } from '../middleware/error.js';

export interface CartView {
  restaurant: {
    id: string;
    name: string;
    city: string;
    isOpen: boolean;
    rating: number;
  } | null;
  items: Array<{
    dishId: string;
    name: string;
    vegType: 'veg' | 'egg' | 'nonveg';
    jainFriendly: boolean;
    spiceLevel: number;
    allergens: string[];
    unitPrice: number;
    quantity: number;
    lineTotal: number;
    prepMinutes: number;
    safeForUser: boolean;
    safetyViolations: string[];
  }>;
  itemCount: number;
  subtotal: number;
  deliveryFee: number;
  totalAmount: number;
  etaMinutes: number | null;
  distanceKm: number | null;
  userBudget: number;
  withinBudget: boolean;
  requiresHighValueApproval: boolean;
  warnings: string[];
}

export async function viewCart(user: User): Promise<CartView> {
  const cartItems = await prisma.cartItem.findMany({
    where: { userId: user.id },
    include: {
      dish: {
        include: { restaurant: true },
      },
    },
    orderBy: { createdAt: 'asc' },
  });

  if (cartItems.length === 0) {
    return {
      restaurant: null,
      items: [],
      itemCount: 0,
      subtotal: 0,
      deliveryFee: 0,
      totalAmount: 0,
      etaMinutes: null,
      distanceKm: null,
      userBudget: user.defaultBudget,
      withinBudget: true,
      requiresHighValueApproval: false,
      warnings: [],
    };
  }

  const restaurant = cartItems[0].dish.restaurant;
  const userCoords = resolveUserCoords(user);
  const warnings: string[] = [];

  if (!restaurant.isOpen) {
    warnings.push(`${restaurant.name} is currently closed and cannot accept orders.`);
  }

  let subtotal = 0;
  let itemCount = 0;
  let maxPrep = 0;

  const items = cartItems.map((ci) => {
    const safety = evaluateDishSafety(user, ci.dish);
    const lineTotal = ci.dish.price * ci.quantity;
    subtotal += lineTotal;
    itemCount += ci.quantity;
    maxPrep = Math.max(maxPrep, ci.dish.prepMinutes);

    if (!safety.safe) {
      warnings.push(...safety.violations.map((v) => v.message));
    }

    return {
      dishId: ci.dish.id,
      name: ci.dish.name,
      vegType: ci.dish.vegType,
      jainFriendly: ci.dish.jainFriendly,
      spiceLevel: ci.dish.spiceLevel,
      allergens: ci.dish.allergens,
      unitPrice: ci.dish.price,
      quantity: ci.quantity,
      lineTotal,
      prepMinutes: ci.dish.prepMinutes,
      safeForUser: safety.safe,
      safetyViolations: safety.violations.map((v) => v.message),
    };
  });

  const estimate = calculateDeliveryEstimate(
    { lat: restaurant.lat, lng: restaurant.lng },
    userCoords,
    maxPrep,
  );

  const totalAmount = subtotal + estimate.deliveryFee;
  const withinBudget = totalAmount <= user.defaultBudget;
  const requiresHighValueApproval = totalAmount > config.HIGH_VALUE_APPROVAL_THRESHOLD;

  if (!withinBudget) {
    warnings.push(
      `Order total (₹${totalAmount}) exceeds your default budget of ₹${user.defaultBudget}.`,
    );
  }
  if (requiresHighValueApproval) {
    warnings.push(
      `High-value order: total ₹${totalAmount} exceeds ₹${config.HIGH_VALUE_APPROVAL_THRESHOLD} and requires explicit additional approval.`,
    );
  }

  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      isOpen: restaurant.isOpen,
      rating: restaurant.rating,
    },
    items,
    itemCount,
    subtotal,
    deliveryFee: estimate.deliveryFee,
    totalAmount,
    etaMinutes: estimate.etaMinutes,
    distanceKm: estimate.distanceKm,
    userBudget: user.defaultBudget,
    withinBudget,
    requiresHighValueApproval,
    warnings: [...new Set(warnings)],
  };
}

export async function addToCart(
  user: User,
  input: { dishId: string; quantity: number },
): Promise<CartView> {
  const dish = await prisma.dish.findUnique({
    where: { id: input.dishId.trim() },
    include: { restaurant: true },
  });

  if (!dish) {
    throw new AppError('DISH_NOT_FOUND', `Dish "${input.dishId}" was not found.`, 404);
  }

  if (!dish.restaurant.isOpen) {
    throw new AppError(
      'RESTAURANT_CLOSED',
      `${dish.restaurant.name} (${dish.restaurant.id}) is currently closed and cannot accept orders.`,
      400,
    );
  }

  // HARD BACKEND SAFETY GUARDRAILS: allergens, unknown allergens, veg, jain, eggetarian
  const safety = evaluateDishSafety(user, dish);
  if (!safety.safe) {
    const primary = safety.violations[0];
    throw new AppError(
      primary.code,
      safety.violations.map((v) => v.message).join(' '),
      400,
      { dishId: dish.id, violations: safety.violations },
    );
  }

  // Enforce single-restaurant cart cleanly
  const existingCart = await prisma.cartItem.findMany({
    where: { userId: user.id },
    include: { dish: true },
  });

  if (existingCart.length > 0 && existingCart[0].dish.restaurantId !== dish.restaurantId) {
    throw new AppError(
      'MULTIPLE_RESTAURANTS',
      `Your cart currently contains items from another restaurant (${existingCart[0].dish.restaurantId}). Clear your cart before adding items from ${dish.restaurant.name} (${dish.restaurantId}).`,
      409,
    );
  }

  const existingItem = existingCart.find((ci) => ci.dishId === dish.id);
  const newQty = (existingItem?.quantity ?? 0) + input.quantity;
  if (newQty > 50) {
    throw new AppError('INVALID_QUANTITY', 'Maximum quantity per dish is 50.', 400);
  }

  await prisma.cartItem.upsert({
    where: { userId_dishId: { userId: user.id, dishId: dish.id } },
    update: { quantity: newQty },
    create: { userId: user.id, dishId: dish.id, quantity: input.quantity },
  });

  return viewCart(user);
}

export async function updateCartItemQuantity(
  user: User,
  dishId: string,
  quantity: number,
): Promise<CartView> {
  const existing = await prisma.cartItem.findUnique({
    where: { userId_dishId: { userId: user.id, dishId: dishId.trim() } },
    include: { dish: { include: { restaurant: true } } },
  });

  if (!existing) {
    throw new AppError('CART_ITEM_NOT_FOUND', `Dish "${dishId}" is not in your cart.`, 404);
  }

  if (quantity <= 0) {
    await prisma.cartItem.delete({
      where: { userId_dishId: { userId: user.id, dishId: dishId.trim() } },
    });
    return viewCart(user);
  }

  if (!existing.dish.restaurant.isOpen) {
    throw new AppError(
      'RESTAURANT_CLOSED',
      `${existing.dish.restaurant.name} is currently closed.`,
      400,
    );
  }

  const safety = evaluateDishSafety(user, existing.dish);
  if (!safety.safe) {
    throw new AppError(
      safety.violations[0].code,
      safety.violations.map((v) => v.message).join(' '),
      400,
    );
  }

  await prisma.cartItem.update({
    where: { userId_dishId: { userId: user.id, dishId: dishId.trim() } },
    data: { quantity },
  });

  return viewCart(user);
}

export async function removeCartItem(user: User, dishId: string): Promise<CartView> {
  const deleted = await prisma.cartItem.deleteMany({
    where: { userId: user.id, dishId: dishId.trim() },
  });
  if (deleted.count === 0) {
    throw new AppError('CART_ITEM_NOT_FOUND', `Dish "${dishId}" is not in your cart.`, 404);
  }
  return viewCart(user);
}

export async function clearCart(user: User): Promise<CartView> {
  await prisma.cartItem.deleteMany({ where: { userId: user.id } });
  return viewCart(user);
}
