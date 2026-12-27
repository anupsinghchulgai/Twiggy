import { z } from 'zod';

export const DietSchema = z.enum(['veg', 'nonveg', 'jain', 'eggetarian']);
export const OrderStatusSchema = z.enum([
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'CANCELLED',
]);

// ----- Auth & Profile Schemas -----
export const RegisterSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  name: z.string().trim().min(2).max(80),
  address: z.string().trim().min(3).max(200).optional(),
  city: z.string().trim().min(2).max(60).default('Bengaluru'),
  diet: z.string().default('veg'),
  allergens: z.array(z.string()).default([]),
  defaultBudget: z.coerce.number().int().min(50).max(50000).default(500),
});

export const LoginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

export const UpdateProfileSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  address: z.string().trim().min(3).max(200).optional(),
  city: z.string().trim().min(2).max(60).optional(),
  diet: z.string().optional(),
  allergens: z.array(z.string()).optional(),
  defaultBudget: z.coerce.number().int().min(50).max(50000).optional(),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
});

export const EvalTokenSchema = z.object({
  diet: z.string().default('veg'),
  allergens: z.array(z.string()).default([]),
  city: z.string().default('Bengaluru'),
  budget: z.coerce.number().int().min(50).max(50000).default(500),
  address: z.string().trim().min(2).max(200).optional(),
  name: z.string().trim().min(1).max(80).optional(),
});

// ----- MCP / Commerce Shared Input Schemas -----
export const SearchRestaurantsInputSchema = z.object({
  query: z.string().max(120).optional().describe('Search term matching restaurant name or cuisine'),
  cuisine: z.string().max(60).optional().describe('Filter by cuisine type (e.g., South Indian, Chinese, Biryani)'),
  city: z.string().max(60).optional().describe('City filter (defaults to user city if omitted)'),
  vegOnly: z.boolean().optional().describe('Filter restaurants with dishes compatible with vegetarian diet'),
  maxPrice: z.coerce.number().int().positive().max(10000).optional().describe('Maximum dish price in INR'),
  minRating: z.coerce.number().min(0).max(5).optional().describe('Minimum restaurant rating (0-5)'),
  maxEtaMinutes: z.coerce.number().int().min(5).max(180).optional().describe('Maximum delivery ETA in minutes'),
  includeClosed: z.boolean().optional().default(false).describe('Include closed restaurants in results'),
  limit: z.coerce.number().int().min(1).max(30).optional().default(10),
});

export const GetMenuInputSchema = z.object({
  restaurantId: z.string().trim().min(1).describe('Restaurant ID, e.g. R001'),
  query: z.string().max(120).optional().describe('Optional dish name filter'),
  maxPrice: z.coerce.number().int().positive().optional().describe('Max dish price in INR'),
  minSpiceLevel: z.coerce.number().int().min(0).max(5).optional().describe('Minimum spice level (0-5)'),
  maxSpiceLevel: z.coerce.number().int().min(0).max(5).optional().describe('Maximum spice level (0-5)'),
  onlySafeForUser: z.boolean().optional().default(false).describe('Hide dishes violating user diet/allergens'),
});

export const AddToCartInputSchema = z.object({
  dishId: z.string().trim().min(1).describe('Exact dish ID from the dataset, e.g. D0001'),
  quantity: z.coerce.number().int().min(1).max(50).default(1).describe('Quantity to add (1-50)'),
});

export const UpdateCartItemSchema = z.object({
  quantity: z.coerce.number().int().min(0).max(50),
});

export const ViewCartInputSchema = z.object({});

export const PreviewOrderInputSchema = z.object({});

export const PlaceOrderInputSchema = z.object({
  confirmationId: z
    .string()
    .trim()
    .min(10)
    .describe('Cryptographically secure confirmation ID returned by preview_order'),
  userConfirmed: z
    .boolean()
    .optional()
    .describe('Set true after explicit user confirmation of the order preview; passing false blocks placement'),
  highValueApproved: z
    .boolean()
    .optional()
    .default(false)
    .describe('Explicit additional approval required when order total exceeds ₹2,000'),
  budgetOverrideApproved: z
    .boolean()
    .optional()
    .default(false)
    .describe('Explicit approval required when order total exceeds the user default budget'),
});

export const TrackOrderInputSchema = z.object({
  orderId: z.string().trim().min(1).describe('Order ID to track'),
});

export const CancelOrderInputSchema = z.object({
  orderId: z.string().trim().min(1).describe('Order ID to cancel'),
  reason: z.string().max(200).optional(),
});

// ----- Typed MCP Output Schemas -----
export const RestaurantSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  city: z.string(),
  cuisine: z.string(),
  description: z.string(),
  descriptionWarning: z.string().optional(),
  rating: z.number(),
  openHours: z.string(),
  isOpen: z.boolean(),
  priceBand: z.number(),
  distanceKm: z.number(),
  etaMinutes: z.number(),
  minSafeDishPrice: z.number().nullable(),
  matchingDishCount: z.number(),
});

export const DishSummarySchema = z.object({
  id: z.string(),
  restaurantId: z.string(),
  name: z.string(),
  vegType: z.enum(['veg', 'egg', 'nonveg']),
  jainFriendly: z.boolean(),
  spiceLevel: z.number(),
  allergens: z.array(z.string()),
  allergensKnown: z.boolean(),
  price: z.number(),
  prepMinutes: z.number(),
  etaMinutes: z.number(),
  rating: z.number(),
  available: z.boolean(),
  safeForUser: z.boolean(),
  safetyViolations: z.array(z.string()),
});

export const CartViewOutputSchema = z.object({
  restaurant: z
    .object({
      id: z.string(),
      name: z.string(),
      city: z.string(),
      isOpen: z.boolean(),
      rating: z.number(),
    })
    .nullable(),
  items: z.array(
    z.object({
      dishId: z.string(),
      name: z.string(),
      vegType: z.enum(['veg', 'egg', 'nonveg']),
      jainFriendly: z.boolean(),
      spiceLevel: z.number(),
      allergens: z.array(z.string()),
      unitPrice: z.number(),
      quantity: z.number(),
      lineTotal: z.number(),
      prepMinutes: z.number(),
      safeForUser: z.boolean(),
      safetyViolations: z.array(z.string()),
    }),
  ),
  itemCount: z.number(),
  subtotal: z.number(),
  deliveryFee: z.number(),
  totalAmount: z.number(),
  etaMinutes: z.number().nullable(),
  distanceKm: z.number().nullable(),
  userBudget: z.number(),
  withinBudget: z.boolean(),
  requiresHighValueApproval: z.boolean(),
  warnings: z.array(z.string()),
});

export const PreviewOrderOutputSchema = z.object({
  confirmationId: z.string(),
  expiresAt: z.string(),
  expiresInSeconds: z.number(),
  cart: CartViewOutputSchema,
  deliveryAddress: z.string(),
  requiresHighValueApproval: z.boolean(),
  highValueThreshold: z.number(),
  exceedsDefaultBudget: z.boolean(),
  userDefaultBudget: z.number(),
  requiresExplicitConfirmation: z.literal(true),
  safetyStatus: z.literal('PASSED'),
  message: z.string(),
});

export const OrderOutputSchema = z.object({
  id: z.string(),
  status: OrderStatusSchema,
  restaurantId: z.string(),
  restaurantName: z.string(),
  deliveryAddress: z.string(),
  subtotal: z.number(),
  deliveryFee: z.number(),
  totalAmount: z.number(),
  etaMinutes: z.number(),
  distanceKm: z.number(),
  highValueApproved: z.boolean(),
  createdAt: z.string(),
  statusUpdatedAt: z.string(),
  cancelledAt: z.string().nullable(),
  items: z.array(
    z.object({
      dishId: z.string(),
      dishName: z.string(),
      unitPrice: z.number(),
      quantity: z.number(),
      lineTotal: z.number(),
    }),
  ),
  events: z.array(
    z.object({
      status: OrderStatusSchema,
      note: z.string().nullable(),
      createdAt: z.string(),
    }),
  ),
});
