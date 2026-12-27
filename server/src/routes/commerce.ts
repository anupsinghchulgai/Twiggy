import { Router } from 'express';
import {
  AddToCartInputSchema,
  CancelOrderInputSchema,
  GetMenuInputSchema,
  PlaceOrderInputSchema,
  SearchRestaurantsInputSchema,
  UpdateCartItemSchema,
} from '../domain/schemas.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import {
  addToCart,
  clearCart,
  removeCartItem,
  updateCartItemQuantity,
  viewCart,
} from '../services/cartService.js';
import {
  getRestaurantDetails,
  getRestaurantMenu,
  listCuisinesAndCities,
  searchRestaurants,
} from '../services/catalogService.js';
import {
  advanceOrderStatus,
  cancelOrder,
  listUserOrders,
  placeOrder,
  previewOrder,
  trackOrder,
} from '../services/orderService.js';

export const commerceRouter = Router();

commerceRouter.get('/meta', async (_req, res, next) => {
  try {
    const meta = await listCuisinesAndCities();
    res.json(meta);
  } catch (err) {
    next(err);
  }
});

// All commerce endpoints require an authenticated user
commerceRouter.use(requireAuth);

// --- Restaurants & Menus ---
commerceRouter.get('/restaurants', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = SearchRestaurantsInputSchema.parse({
      query: req.query.query ?? req.query.q,
      cuisine: req.query.cuisine,
      city: req.query.city,
      vegOnly: req.query.vegOnly === 'true' ? true : req.query.vegOnly === 'false' ? false : undefined,
      maxPrice: req.query.maxPrice,
      minRating: req.query.minRating,
      maxEtaMinutes: req.query.maxEtaMinutes ?? req.query.maxEta,
      includeClosed: req.query.includeClosed === 'true',
      limit: req.query.limit,
    });
    const result = await searchRestaurants(req.user!, parsed);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

commerceRouter.get('/restaurants/:id', async (req: AuthenticatedRequest, res, next) => {
  try {
    const result = await getRestaurantDetails(req.user!, String(req.params.id));
    res.json(result);
  } catch (err) {
    next(err);
  }
});

commerceRouter.get('/restaurants/:id/menu', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = GetMenuInputSchema.parse({
      restaurantId: String(req.params.id),
      query: req.query.query ?? req.query.q,
      maxPrice: req.query.maxPrice,
      minSpiceLevel: req.query.minSpiceLevel,
      maxSpiceLevel: req.query.maxSpiceLevel,
      onlySafeForUser: req.query.onlySafeForUser === 'true',
    });
    const result = await getRestaurantMenu(req.user!, parsed);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// --- Cart ---
commerceRouter.get('/cart', async (req: AuthenticatedRequest, res, next) => {
  try {
    const cart = await viewCart(req.user!);
    res.json(cart);
  } catch (err) {
    next(err);
  }
});

commerceRouter.post('/cart/items', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = AddToCartInputSchema.parse(req.body);
    const cart = await addToCart(req.user!, parsed);
    res.status(201).json(cart);
  } catch (err) {
    next(err);
  }
});

commerceRouter.patch('/cart/items/:dishId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = UpdateCartItemSchema.parse(req.body);
    const cart = await updateCartItemQuantity(req.user!, String(req.params.dishId), parsed.quantity);
    res.json(cart);
  } catch (err) {
    next(err);
  }
});

commerceRouter.delete('/cart/items/:dishId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const cart = await removeCartItem(req.user!, String(req.params.dishId));
    res.json(cart);
  } catch (err) {
    next(err);
  }
});

commerceRouter.delete('/cart', async (req: AuthenticatedRequest, res, next) => {
  try {
    const cart = await clearCart(req.user!);
    res.json(cart);
  } catch (err) {
    next(err);
  }
});

// --- Orders ---
commerceRouter.post('/orders/preview', async (req: AuthenticatedRequest, res, next) => {
  try {
    const preview = await previewOrder(req.user!);
    res.json(preview);
  } catch (err) {
    next(err);
  }
});

commerceRouter.post('/orders', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = PlaceOrderInputSchema.parse(req.body);
    const order = await placeOrder(req.user!, {
      confirmationId: parsed.confirmationId,
      userConfirmed: req.body?.userConfirmed,
      highValueApproved: parsed.highValueApproved,
      budgetOverrideApproved: parsed.budgetOverrideApproved,
    });
    res.status(201).json(order);
  } catch (err) {
    next(err);
  }
});

commerceRouter.get('/orders', async (req: AuthenticatedRequest, res, next) => {
  try {
    const orders = await listUserOrders(req.user!);
    res.json({ orders });
  } catch (err) {
    next(err);
  }
});

commerceRouter.get('/orders/:id', async (req: AuthenticatedRequest, res, next) => {
  try {
    const order = await trackOrder(req.user!, String(req.params.id));
    res.json(order);
  } catch (err) {
    next(err);
  }
});

commerceRouter.post('/orders/:id/cancel', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = CancelOrderInputSchema.parse({
      orderId: String(req.params.id),
      reason: req.body?.reason,
    });
    const order = await cancelOrder(req.user!, parsed.orderId, parsed.reason);
    res.json(order);
  } catch (err) {
    next(err);
  }
});

commerceRouter.post('/orders/:id/simulate-advance', async (req: AuthenticatedRequest, res, next) => {
  try {
    const order = await advanceOrderStatus(req.user!, String(req.params.id));
    res.json(order);
  } catch (err) {
    next(err);
  }
});
