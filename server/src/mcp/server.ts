import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { User } from '@prisma/client';
import { z } from 'zod';
import {
  AddToCartInputSchema,
  CancelOrderInputSchema,
  CartViewOutputSchema,
  DishSummarySchema,
  GetMenuInputSchema,
  OrderOutputSchema,
  PlaceOrderInputSchema,
  PreviewOrderInputSchema,
  PreviewOrderOutputSchema,
  RestaurantSummarySchema,
  SearchRestaurantsInputSchema,
  TrackOrderInputSchema,
  ViewCartInputSchema,
} from '../domain/schemas.js';
import { formatToolError } from '../middleware/error.js';
import { addToCart, viewCart } from '../services/cartService.js';
import { getRestaurantMenu, searchRestaurants } from '../services/catalogService.js';
import { cancelOrder, placeOrder, previewOrder, trackOrder } from '../services/orderService.js';

function okResult<T extends Record<string, unknown>>(payload: T) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload,
  };
}

function errResult(err: unknown) {
  const formatted = formatToolError(err);
  return {
    isError: true,
    content: [{ type: 'text' as const, text: JSON.stringify({ error: formatted }, null, 2) }],
  };
}

/**
 * Creates a user-scoped MCP Server instance exposing EXACTLY the 8 required Twiggy tools.
 * Every tool delegates directly to the shared Commerce services and enforces user ownership.
 */
export function createTwiggyMcpServer(user: User): McpServer {
  const server = new McpServer({
    name: 'twiggy-mcp',
    version: '1.0.0',
  });

  // 1. search_restaurants
  server.registerTool(
    'search_restaurants',
    {
      title: 'Search Restaurants',
      description:
        'Search Twiggy restaurants filtered by city, cuisine, vegetarian availability, price, rating, and delivery ETA. Respects the authenticated user diet and allergens.',
      inputSchema: SearchRestaurantsInputSchema.shape,
      outputSchema: {
        city: z.string(),
        userDiet: z.string(),
        userAllergens: z.array(z.string()),
        totalMatches: z.number(),
        restaurants: z.array(RestaurantSummarySchema),
      },
    },
    async (args) => {
      try {
        const parsed = SearchRestaurantsInputSchema.parse(args);
        const result = await searchRestaurants(user, parsed);
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  );

  // 2. get_menu
  server.registerTool(
    'get_menu',
    {
      title: 'Get Restaurant Menu',
      description:
        'Retrieve dishes for a specific restaurant ID (e.g. R001) with safety annotations for the authenticated user dietary preferences and allergens.',
      inputSchema: GetMenuInputSchema.shape,
      outputSchema: {
        restaurant: z.object({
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
        }),
        userDiet: z.string(),
        userAllergens: z.array(z.string()),
        totalDishes: z.number(),
        dishes: z.array(DishSummarySchema),
      },
    },
    async (args) => {
      try {
        const parsed = GetMenuInputSchema.parse(args);
        const result = await getRestaurantMenu(user, parsed);
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  );

  // 3. add_to_cart
  server.registerTool(
    'add_to_cart',
    {
      title: 'Add Dish to Cart',
      description:
        'Add a dish by ID (e.g. D0001) to the authenticated user cart. Backend strictly blocks closed restaurants, dietary violations, and allergens.',
      inputSchema: AddToCartInputSchema.shape,
      outputSchema: CartViewOutputSchema.shape,
    },
    async (args) => {
      try {
        const parsed = AddToCartInputSchema.parse(args);
        const cart = await addToCart(user, parsed);
        return okResult(cart as unknown as Record<string, unknown>);
      } catch (err) {
        return errResult(err);
      }
    },
  );

  // 4. view_cart
  server.registerTool(
    'view_cart',
    {
      title: 'View Cart',
      description:
        'View the authenticated user current cart, subtotal, delivery fee, ETA, budget check, and safety status.',
      inputSchema: ViewCartInputSchema.shape,
      outputSchema: CartViewOutputSchema.shape,
    },
    async () => {
      try {
        const cart = await viewCart(user);
        return okResult(cart as unknown as Record<string, unknown>);
      } catch (err) {
        return errResult(err);
      }
    },
  );

  // 5. preview_order
  server.registerTool(
    'preview_order',
    {
      title: 'Preview Order',
      description:
        'Validate cart safety, budget, restaurant status, and calculate totals. Generates a short-lived single-use cryptographically secure confirmationId required by place_order.',
      inputSchema: PreviewOrderInputSchema.shape,
      outputSchema: PreviewOrderOutputSchema.shape,
    },
    async () => {
      try {
        const preview = await previewOrder(user);
        return okResult(preview as unknown as Record<string, unknown>);
      } catch (err) {
        return errResult(err);
      }
    },
  );

  // 6. place_order
  server.registerTool(
    'place_order',
    {
      title: 'Place Order',
      description:
        'Place the order ONLY after explicit user confirmation using the server-issued confirmationId from preview_order. Enforces user ownership, expiry, single-use, cart fingerprint, budget, and >₹2,000 approval.',
      inputSchema: PlaceOrderInputSchema.shape,
      outputSchema: OrderOutputSchema.shape,
    },
    async (args) => {
      try {
        const parsed = PlaceOrderInputSchema.parse(args);
        const order = await placeOrder(user, {
          confirmationId: parsed.confirmationId,
          userConfirmed: args.userConfirmed,
          highValueApproved: parsed.highValueApproved,
          budgetOverrideApproved: parsed.budgetOverrideApproved,
        });
        return okResult(order as unknown as Record<string, unknown>);
      } catch (err) {
        return errResult(err);
      }
    },
  );

  // 7. track_order
  server.registerTool(
    'track_order',
    {
      title: 'Track Order',
      description: 'Fetch current status, ETA, items, and status timeline events for an order owned by the authenticated user.',
      inputSchema: TrackOrderInputSchema.shape,
      outputSchema: OrderOutputSchema.shape,
    },
    async (args) => {
      try {
        const parsed = TrackOrderInputSchema.parse(args);
        const order = await trackOrder(user, parsed.orderId);
        return okResult(order as unknown as Record<string, unknown>);
      } catch (err) {
        return errResult(err);
      }
    },
  );

  // 8. cancel_order
  server.registerTool(
    'cancel_order',
    {
      title: 'Cancel Order',
      description: 'Cancel an eligible order (PLACED or ACCEPTED) owned by the authenticated user.',
      inputSchema: CancelOrderInputSchema.shape,
      outputSchema: OrderOutputSchema.shape,
    },
    async (args) => {
      try {
        const parsed = CancelOrderInputSchema.parse(args);
        const order = await cancelOrder(user, parsed.orderId, parsed.reason);
        return okResult(order as unknown as Record<string, unknown>);
      } catch (err) {
        return errResult(err);
      }
    },
  );

  return server;
}
