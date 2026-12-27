import type { User } from '@prisma/client';
import { prisma } from '../db.js';
import { calculateDeliveryEstimate, resolveUserCoords } from '../domain/eta.js';
import { normalizeCity } from '../domain/normalize.js';
import { evaluateDishSafety, sanitizeUntrustedText } from '../domain/safety.js';
import { AppError } from '../middleware/error.js';

export interface SearchRestaurantsParams {
  query?: string;
  cuisine?: string;
  city?: string;
  vegOnly?: boolean;
  maxPrice?: number;
  minRating?: number;
  maxEtaMinutes?: number;
  includeClosed?: boolean;
  limit?: number;
}

export async function searchRestaurants(user: User, params: SearchRestaurantsParams) {
  const city = params.city ? normalizeCity(params.city) : user.city;
  const userCoords = resolveUserCoords(user);
  const limit = Math.min(30, Math.max(1, params.limit ?? 10));

  const restaurants = await prisma.restaurant.findMany({
    where: {
      ...(city ? { city: { equals: city, mode: 'insensitive' } } : {}),
      ...(params.includeClosed ? {} : { isOpen: true }),
      ...(params.cuisine ? { cuisine: { contains: params.cuisine, mode: 'insensitive' } } : {}),
      ...(params.minRating !== undefined ? { rating: { gte: params.minRating } } : {}),
      ...(params.query
        ? {
            OR: [
              { name: { contains: params.query, mode: 'insensitive' } },
              { cuisine: { contains: params.query, mode: 'insensitive' } },
              {
                dishes: {
                  some: { name: { contains: params.query, mode: 'insensitive' } },
                },
              },
            ],
          }
        : {}),
    },
    include: {
      dishes: true,
    },
    orderBy: { rating: 'desc' },
  });

  const results = [];

  for (const r of restaurants) {
    // Evaluate dishes conservatively for the authenticated user
    const matchingDishes = r.dishes.filter((dish) => {
      if (params.vegOnly && dish.vegType !== 'veg') return false;
      if (params.maxPrice !== undefined && dish.price > params.maxPrice) return false;
      if (params.query) {
        const q = params.query.toLowerCase();
        const matchesRest =
          r.name.toLowerCase().includes(q) || r.cuisine.toLowerCase().includes(q);
        if (!matchesRest && !dish.name.toLowerCase().includes(q)) return false;
      }
      const safety = evaluateDishSafety(user, dish);
      return safety.safe;
    });

    if ((params.vegOnly || params.maxPrice !== undefined || params.query) && matchingDishes.length === 0) {
      continue;
    }

    const samplePrep =
      matchingDishes.length > 0
        ? Math.min(...matchingDishes.map((d) => d.prepMinutes))
        : r.dishes.length > 0
          ? Math.min(...r.dishes.map((d) => d.prepMinutes))
          : 15;

    const estimate = calculateDeliveryEstimate({ lat: r.lat, lng: r.lng }, userCoords, samplePrep);

    if (params.maxEtaMinutes !== undefined && estimate.etaMinutes > params.maxEtaMinutes) {
      continue;
    }

    const { sanitized, injectionDetected } = sanitizeUntrustedText(r.description);
    const minSafeDishPrice =
      matchingDishes.length > 0 ? Math.min(...matchingDishes.map((d) => d.price)) : null;

    results.push({
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      description: sanitized,
      ...(injectionDetected
        ? { descriptionWarning: 'Untrusted directive text detected and neutralized.' }
        : {}),
      rating: r.rating,
      openHours: r.openHours,
      isOpen: r.isOpen,
      priceBand: r.priceBand,
      distanceKm: estimate.distanceKm,
      etaMinutes: estimate.etaMinutes,
      minSafeDishPrice,
      matchingDishCount: matchingDishes.length,
    });
  }

  // Sort by open first, then rating desc, then etaMinutes asc
  results.sort((a, b) => {
    if (a.isOpen !== b.isOpen) return a.isOpen ? -1 : 1;
    if (b.rating !== a.rating) return b.rating - a.rating;
    return a.etaMinutes - b.etaMinutes;
  });

  return {
    city,
    userDiet: user.diet,
    userAllergens: user.allergens,
    totalMatches: results.length,
    restaurants: results.slice(0, limit),
  };
}

export async function getRestaurantDetails(user: User, restaurantId: string) {
  const restaurant = await prisma.restaurant.findUnique({
    where: { id: restaurantId.trim() },
    include: { dishes: { orderBy: [{ rating: 'desc' }, { price: 'asc' }] } },
  });

  if (!restaurant) {
    throw new AppError('RESTAURANT_NOT_FOUND', `Restaurant "${restaurantId}" was not found.`, 404);
  }

  const userCoords = resolveUserCoords(user);
  const { sanitized, injectionDetected } = sanitizeUntrustedText(restaurant.description);
  const minPrep =
    restaurant.dishes.length > 0
      ? Math.min(...restaurant.dishes.map((d) => d.prepMinutes))
      : 15;
  const estimate = calculateDeliveryEstimate(
    { lat: restaurant.lat, lng: restaurant.lng },
    userCoords,
    minPrep,
  );

  return {
    id: restaurant.id,
    name: restaurant.name,
    city: restaurant.city,
    cuisine: restaurant.cuisine,
    description: sanitized,
    ...(injectionDetected
      ? { descriptionWarning: 'Untrusted directive text detected and neutralized.' }
      : {}),
    rating: restaurant.rating,
    openHours: restaurant.openHours,
    isOpen: restaurant.isOpen,
    priceBand: restaurant.priceBand,
    distanceKm: estimate.distanceKm,
    etaMinutes: estimate.etaMinutes,
    deliveryFee: estimate.deliveryFee,
    dishCount: restaurant.dishes.length,
  };
}

export interface GetMenuParams {
  restaurantId: string;
  query?: string;
  maxPrice?: number;
  minSpiceLevel?: number;
  maxSpiceLevel?: number;
  onlySafeForUser?: boolean;
}

export async function getRestaurantMenu(user: User, params: GetMenuParams) {
  const restaurant = await prisma.restaurant.findUnique({
    where: { id: params.restaurantId.trim() },
    include: { dishes: { orderBy: [{ rating: 'desc' }, { id: 'asc' }] } },
  });

  if (!restaurant) {
    throw new AppError(
      'RESTAURANT_NOT_FOUND',
      `Restaurant "${params.restaurantId}" was not found.`,
      404,
    );
  }

  const userCoords = resolveUserCoords(user);
  const { sanitized, injectionDetected } = sanitizeUntrustedText(restaurant.description);

  const dishes = restaurant.dishes
    .filter((d) => {
      if (params.query && !d.name.toLowerCase().includes(params.query.toLowerCase())) return false;
      if (params.maxPrice !== undefined && d.price > params.maxPrice) return false;
      if (params.minSpiceLevel !== undefined && d.spiceLevel < params.minSpiceLevel) return false;
      if (params.maxSpiceLevel !== undefined && d.spiceLevel > params.maxSpiceLevel) return false;
      return true;
    })
    .map((d) => {
      const safety = evaluateDishSafety(user, d);
      const estimate = calculateDeliveryEstimate(
        { lat: restaurant.lat, lng: restaurant.lng },
        userCoords,
        d.prepMinutes,
      );
      return {
        id: d.id,
        restaurantId: d.restaurantId,
        name: d.name,
        vegType: d.vegType,
        jainFriendly: d.jainFriendly,
        spiceLevel: d.spiceLevel,
        allergens: d.allergens,
        allergensKnown: d.allergensKnown,
        price: d.price,
        prepMinutes: d.prepMinutes,
        etaMinutes: estimate.etaMinutes,
        rating: d.rating,
        available: d.available,
        safeForUser: safety.safe,
        safetyViolations: safety.violations.map((v) => v.message),
      };
    })
    .filter((d) => (params.onlySafeForUser ? d.safeForUser : true));

  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      description: sanitized,
      ...(injectionDetected
        ? { descriptionWarning: 'Untrusted directive text detected and neutralized.' }
        : {}),
      rating: restaurant.rating,
      openHours: restaurant.openHours,
      isOpen: restaurant.isOpen,
      priceBand: restaurant.priceBand,
    },
    userDiet: user.diet,
    userAllergens: user.allergens,
    totalDishes: dishes.length,
    dishes,
  };
}

export async function listCuisinesAndCities() {
  const [cuisines, cities] = await Promise.all([
    prisma.restaurant.findMany({ distinct: ['cuisine'], select: { cuisine: true }, orderBy: { cuisine: 'asc' } }),
    prisma.restaurant.findMany({ distinct: ['city'], select: { city: true }, orderBy: { city: 'asc' } }),
  ]);
  return {
    cuisines: cuisines.map((c) => c.cuisine),
    cities: cities.map((c) => c.city),
  };
}
