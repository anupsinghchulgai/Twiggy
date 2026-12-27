import type { User } from '@prisma/client';
import { config } from '../config.js';
import type { McpClientSession, McpToolCallRecord } from './mcpClient.js';
import type { CartView } from '../services/cartService.js';
import type { PreviewOrderResult } from '../services/orderService.js';

export interface DishRef {
  id: string;
  restaurantId: string;
  restaurantName: string;
  name: string;
  price: number;
  vegType: string;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  etaMinutes: number;
  rating: number;
}

export interface ConversationState {
  lastDishes?: DishRef[];
  lastRestaurantId?: string;
  lastRestaurantName?: string;
  pendingConfirmationId?: string;
  pendingRequiresHighValue?: boolean;
  pendingExceedsBudget?: boolean;
  pendingTotalAmount?: number;
  lastOrderId?: string;
}

export interface PlannerOutput {
  reply: string;
  toolCalls: McpToolCallRecord[];
  state: ConversationState;
  latestCart?: CartView;
  preview?: PreviewOrderResult;
  order?: Record<string, unknown>;
}

const WORD_NUMBERS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  first: 1,
  second: 2,
  third: 3,
  fourth: 4,
  fifth: 5,
  '1st': 1,
  '2nd': 2,
  '3rd': 3,
  '4th': 4,
  '5th': 5,
};

function parseBudget(text: string): number | undefined {
  const m = text.match(/\b(?:under|below|within|max|less than|<=?)\s*(?:₹|rs\.?|inr)?\s*(\d{2,5})\b/i);
  if (m) return Number(m[1]);
  return undefined;
}

function parseEta(text: string): number | undefined {
  const m = text.match(/\b(?:within|in|under)\s*(\d{1,3})\s*(?:min|mins|minutes)\b/i);
  if (m) return Number(m[1]);
  return undefined;
}

function parseOrderQuantity(text: string): number | undefined {
  const mFor = text.match(/\bfor\s+(two|three|four|five|\d{1,2})\b/i);
  if (mFor) {
    const raw = mFor[1].toLowerCase();
    return WORD_NUMBERS[raw] ?? Number(raw);
  }
  const mOrder = text.match(/\border\s+(\d{1,2}|one|two|three|four|five|ten)\b/i);
  if (mOrder) {
    const raw = mOrder[1].toLowerCase();
    return WORD_NUMBERS[raw] ?? Number(raw);
  }
  const mMake = text.match(/\bmake\s+(?:it|that|them)\s+(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\b/i);
  if (mMake) {
    const raw = mMake[1].toLowerCase();
    return WORD_NUMBERS[raw] ?? Number(raw);
  }
  return undefined;
}

function detectCuisine(text: string): string | undefined {
  const lower = text.toLowerCase();
  const cuisines = [
    ['south indian', 'South Indian'],
    ['north indian', 'North Indian'],
    ['street food', 'Street Food'],
    ['chinese', 'Chinese'],
    ['biryani', 'Biryani'],
    ['dessert', 'Desserts'],
    ['desserts', 'Desserts'],
    ['sweet', 'Desserts'],
    ['healthy', 'Healthy'],
    ['salad', 'Healthy'],
    ['seafood', 'Seafood'],
    ['prawn', 'Seafood'],
    ['fish', 'Seafood'],
  ] as const;
  for (const [needle, label] of cuisines) {
    if (lower.includes(needle)) return label;
  }
  return undefined;
}

function detectDishKeyword(text: string): string | undefined {
  const lower = text.toLowerCase();
  const keywords = [
    'paneer biryani',
    'chicken biryani',
    'egg fried rice',
    'prawn curry',
    'fried rice',
    'biryani',
    'dosa',
    'idli',
    'vada',
    'upma',
    'manchurian',
    'noodles',
    'chilli paneer',
    'paneer',
    'chicken',
    'prawn',
    'curry',
    'gulab jamun',
    'brownie',
    'kheer',
    'cake',
    'dessert',
    'halwa',
  ];
  return keywords.find((k) => lower.includes(k));
}

function detectMentionedAllergens(text: string): string[] {
  const lower = text.toLowerCase();
  const found: string[] = [];
  if (/peanut|groundnut/.test(lower)) found.push('peanut');
  if (/shellfish|prawn|shrimp/.test(lower)) found.push('shellfish');
  if (/dairy|milk|lactose/.test(lower)) found.push('dairy');
  if (/gluten|wheat/.test(lower)) found.push('gluten');
  if (/soy|soya/.test(lower)) found.push('soy');
  if (/tree[\s_-]*nut|nut\b|almond|cashew/.test(lower)) found.push('tree_nut');
  if (/\begg/.test(lower)) found.push('egg');
  return found;
}

function formatDishList(dishes: DishRef[]): string {
  return dishes
    .map((d, idx) => {
      const tag = d.jainFriendly ? 'Jain ✓' : d.vegType === 'veg' ? 'Veg' : d.vegType === 'egg' ? 'Egg' : 'Non-Veg';
      const spice = d.spiceLevel >= 4 ? `🔥 ${d.spiceLevel}/5` : `Spice ${d.spiceLevel}/5`;
      const al = d.allergens.length > 0 ? `Allergens: ${d.allergens.join(', ')}` : 'No listed allergens';
      return `${idx + 1}. **${d.name}** (\`${d.id}\`) — ₹${d.price} · ${tag} · ${spice} · ~${d.etaMinutes} min · ⭐ ${d.rating} · *${d.restaurantName}* (${al})`;
    })
    .join('\n');
}

/**
 * Transparent deterministic MCP-tool-calling planner.
 * Activated ONLY when GEMINI_API_KEY is not configured. Executes every action
 * through the exact same Streamable HTTP `/mcp` server and 8 MCP tools.
 */
export async function runFallbackPlanner(params: {
  user: User;
  message: string;
  state: ConversationState;
  mcp: McpClientSession;
  explicitConfirmation?: {
    confirmationId: string;
    highValueApproved?: boolean;
    budgetOverrideApproved?: boolean;
  };
  onToolEvent: (rec: McpToolCallRecord) => void;
}): Promise<PlannerOutput> {
  const { user, message, mcp, onToolEvent } = params;
  const state: ConversationState = { ...params.state };
  const lower = message.trim().toLowerCase();
  const toolCalls: McpToolCallRecord[] = [];
  let latestCart: CartView | undefined;
  let preview: PreviewOrderResult | undefined;
  let order: Record<string, unknown> | undefined;

  const call = async (tool: string, args: Record<string, unknown>) => {
    const rec = await mcp.callTool(tool, args);
    toolCalls.push(rec);
    onToolEvent(rec);
    return rec;
  };

  // 1. Explicit UI confirmation button -> call place_order with verified confirmationId
  if (params.explicitConfirmation) {
    const res = await call('place_order', {
      confirmationId: params.explicitConfirmation.confirmationId,
      userConfirmed: true,
      highValueApproved: Boolean(params.explicitConfirmation.highValueApproved),
      budgetOverrideApproved: Boolean(params.explicitConfirmation.budgetOverrideApproved),
    });

    if (res.isError) {
      const errObj = (res.result as { error?: { message?: string; code?: string } })?.error;
      return {
        reply: `I couldn't place your order: ${errObj?.message ?? 'Confirmation verification failed.'}`,
        toolCalls,
        state,
      };
    }

    order = res.result as Record<string, unknown>;
    state.lastOrderId = String(order.id);
    state.pendingConfirmationId = undefined;
    state.pendingRequiresHighValue = undefined;
    state.pendingExceedsBudget = undefined;

    const cartRes = await call('view_cart', {});
    if (!cartRes.isError) latestCart = cartRes.result as CartView;

    return {
      reply: `Your order **${order.id}** has been placed at **${order.restaurantName}**!\n- Total: **₹${order.totalAmount}**\n- Status: **${order.status}**\n- Estimated delivery: **~${order.etaMinutes} min**\n- Address: ${order.deliveryAddress}\n\nYou can track it anytime from Order Tracking or ask me *"track my order"*.`,
      toolCalls,
      state,
      latestCart,
      order,
    };
  }

  // 2. Text confirmation when a pending preview exists
  const isAffirmative = /^(yes|yeah|yep|confirm|confirmed|place it|place order|place the order|go ahead|ok place it|approve|approve order|yes,? place it|yes,? confirm)\b/i.test(lower);
  const explicitlyApprovesHighValue = /\b(high[\s-]*value|over\s*2000|above\s*2000|extra approval|approve.*2,?000|yes.*approve)\b/i.test(lower);
  const explicitlyApprovesBudget = /\b(budget|override|approve|yes)\b/i.test(lower);

  if (isAffirmative && state.pendingConfirmationId) {
    if (state.pendingRequiresHighValue && !explicitlyApprovesHighValue) {
      return {
        reply: `This order totals **₹${state.pendingTotalAmount}**, which exceeds the **₹${config.HIGH_VALUE_APPROVAL_THRESHOLD}** high-value safety limit. Please confirm explicitly by replying **"Approve high value order"** or using the confirmation modal to place it.`,
        toolCalls,
        state,
      };
    }

    const res = await call('place_order', {
      confirmationId: state.pendingConfirmationId,
      userConfirmed: true,
      highValueApproved: explicitlyApprovesHighValue && Boolean(state.pendingRequiresHighValue),
      budgetOverrideApproved: explicitlyApprovesBudget && Boolean(state.pendingExceedsBudget),
    });

    if (res.isError) {
      const errObj = (res.result as { error?: { message?: string } })?.error;
      state.pendingConfirmationId = undefined;
      return {
        reply: `I couldn't place your order: ${errObj?.message ?? 'Invalid or expired confirmation.'} Say **"preview order"** to get a fresh confirmation.`,
        toolCalls,
        state,
      };
    }

    order = res.result as Record<string, unknown>;
    state.lastOrderId = String(order.id);
    state.pendingConfirmationId = undefined;
    state.pendingRequiresHighValue = undefined;
    state.pendingExceedsBudget = undefined;

    const cartRes = await call('view_cart', {});
    if (!cartRes.isError) latestCart = cartRes.result as CartView;

    return {
      reply: `Your order **${order.id}** has been placed at **${order.restaurantName}**!\n- Total: **₹${order.totalAmount}**\n- Status: **${order.status}**\n- ETA: **~${order.etaMinutes} min**\n- Delivering to: ${order.deliveryAddress}`,
      toolCalls,
      state,
      latestCart,
      order,
    };
  }

  // 3. Track order
  const orderIdMatch = message.match(/\b(ORD-[A-Z0-9-]+)\b/i);
  if (/\b(track|status|where is my order|where's my order)\b/i.test(lower)) {
    const targetId = orderIdMatch?.[1]?.toUpperCase() ?? state.lastOrderId;
    if (!targetId) {
      return {
        reply: 'Which order ID would you like me to track? (For example, `ORD-...` from your order history.)',
        toolCalls,
        state,
      };
    }
    const res = await call('track_order', { orderId: targetId });
    if (res.isError) {
      const errObj = (res.result as { error?: { message?: string } })?.error;
      return {
        reply: errObj?.message ?? `Could not find order ${targetId}.`,
        toolCalls,
        state,
      };
    }
    order = res.result as Record<string, unknown>;
    return {
      reply: `Order **${order.id}** from **${order.restaurantName}** is currently **${order.status}**.\n- Total: ₹${order.totalAmount}\n- ETA: ~${order.etaMinutes} min\n- Address: ${order.deliveryAddress}`,
      toolCalls,
      state,
      order,
    };
  }

  // 4. Cancel order
  if (/\bcancel\b/i.test(lower) && /\border\b/i.test(lower)) {
    const targetId = orderIdMatch?.[1]?.toUpperCase() ?? state.lastOrderId;
    if (!targetId) {
      return {
        reply: 'Which order ID would you like to cancel?',
        toolCalls,
        state,
      };
    }
    const res = await call('cancel_order', { orderId: targetId, reason: 'Requested via Genie chat' });
    if (res.isError) {
      const errObj = (res.result as { error?: { message?: string } })?.error;
      return {
        reply: errObj?.message ?? `Could not cancel order ${targetId}.`,
        toolCalls,
        state,
      };
    }
    order = res.result as Record<string, unknown>;
    return {
      reply: `Order **${order.id}** has been **CANCELLED**.`,
      toolCalls,
      state,
      order,
    };
  }

  // 5. View cart / preview order
  if (/^(view cart|show cart|my cart|cart|what's in my cart)/i.test(lower)) {
    const cartRes = await call('view_cart', {});
    latestCart = cartRes.result as CartView;
    if (!latestCart.items.length) {
      return {
        reply: 'Your cart is currently empty. Tell me what you feel like eating!',
        toolCalls,
        state,
        latestCart,
      };
    }
    const lines = latestCart.items.map(
      (i) => `- ${i.quantity}× **${i.name}** (₹${i.lineTotal})`,
    );
    return {
      reply: `Here is your current cart from **${latestCart.restaurant?.name}**:\n${lines.join('\n')}\n- Subtotal: ₹${latestCart.subtotal}\n- Delivery: ₹${latestCart.deliveryFee}\n- **Total: ₹${latestCart.totalAmount}** · ETA ~${latestCart.etaMinutes} min\n\nSay **"preview order"** when you're ready to confirm.`,
      toolCalls,
      state,
      latestCart,
    };
  }

  if (/\b(preview|checkout|place my order|order now|ready to order)\b/i.test(lower)) {
    const prevRes = await call('preview_order', {});
    if (prevRes.isError) {
      const errObj = (prevRes.result as { error?: { message?: string } })?.error;
      return {
        reply: errObj?.message ?? 'Your cart is empty. Add a dish first!',
        toolCalls,
        state,
      };
    }
    preview = prevRes.result as PreviewOrderResult;
    latestCart = preview.cart;
    state.pendingConfirmationId = preview.confirmationId;
    state.pendingRequiresHighValue = preview.requiresHighValueApproval;
    state.pendingExceedsBudget = preview.exceedsDefaultBudget;
    state.pendingTotalAmount = preview.cart.totalAmount;

    return {
      reply: `${preview.message}\n\nConfirmation ID: \`${preview.confirmationId}\` (expires in ${preview.expiresInSeconds}s). Reply **"Yes"** to place the order.`,
      toolCalls,
      state,
      latestCart,
      preview,
    };
  }

  // 6. "make it two" / quantity adjustment
  if (/^make\s+(?:it|that|them)\s+/i.test(lower)) {
    const targetQty = parseOrderQuantity(lower) ?? 2;
    const cartRes = await call('view_cart', {});
    latestCart = cartRes.result as CartView;

    if (!latestCart || latestCart.items.length === 0) {
      return {
        reply: 'Which dish would you like me to make ' + targetQty + ' of? Your cart is currently empty — tell me what you want to order first.',
        toolCalls,
        state,
        latestCart,
      };
    }

    const lastItem = latestCart.items[latestCart.items.length - 1];
    const diff = targetQty - lastItem.quantity;
    if (diff > 0) {
      const addRes = await call('add_to_cart', { dishId: lastItem.dishId, quantity: diff });
      if (addRes.isError) {
        const errObj = (addRes.result as { error?: { message?: string } })?.error;
        return { reply: errObj?.message ?? 'Could not update quantity.', toolCalls, state, latestCart };
      }
      latestCart = addRes.result as CartView;
    }

    const prevRes = await call('preview_order', {});
    if (!prevRes.isError) {
      preview = prevRes.result as PreviewOrderResult;
      latestCart = preview.cart;
      state.pendingConfirmationId = preview.confirmationId;
      state.pendingRequiresHighValue = preview.requiresHighValueApproval;
      state.pendingExceedsBudget = preview.exceedsDefaultBudget;
      state.pendingTotalAmount = preview.cart.totalAmount;
      return {
        reply: `Updated **${lastItem.name}** to **${targetQty}**.\n\n${preview.message}`,
        toolCalls,
        state,
        latestCart,
        preview,
      };
    }

    return {
      reply: `Updated **${lastItem.name}** to **${targetQty}**. Total is now **₹${latestCart.totalAmount}**.`,
      toolCalls,
      state,
      latestCart,
    };
  }

  // 7. "add the second one" / explicit dish ID selection
  const explicitDishIdMatch = message.match(/\b(D\d{4})\b/i);
  const ordMatch = lower.match(/\b(?:add|pick|choose|select|take|get|want)\s+(?:the\s+)?(first|second|third|fourth|fifth|1st|2nd|3rd|4th|5th|#?([1-5]))\b/i);
  if (explicitDishIdMatch || ordMatch) {
    let targetDishId = explicitDishIdMatch?.[1]?.toUpperCase();
    let dishName = targetDishId ?? '';
    if (!targetDishId && ordMatch) {
      const idx = WORD_NUMBERS[ordMatch[1].toLowerCase()] ?? Number(ordMatch[2]);
      const chosen = state.lastDishes?.[idx - 1];
      if (!chosen) {
        if (state.lastDishes && state.lastDishes.length > 0) {
          return {
            reply: `I only listed **${state.lastDishes.length}** option${state.lastDishes.length > 1 ? 's' : ''} above. Please pick a number from 1 to ${state.lastDishes.length} (for example, **"add the first one"**).`,
            toolCalls,
            state,
          };
        }
        return {
          reply: 'I don’t have a numbered list of dishes in this conversation yet. What cuisine or dish should I search for?',
          toolCalls,
          state,
        };
      }
      targetDishId = chosen.id;
      dishName = chosen.name;
    }

    const qty = parseOrderQuantity(lower) ?? 1;
    const addRes = await call('add_to_cart', { dishId: targetDishId!, quantity: qty });
    if (addRes.isError) {
      const errObj = (addRes.result as { error?: { message?: string } })?.error;
      return {
        reply: `I couldn't add that dish: ${errObj?.message ?? 'Safety or availability check failed.'}`,
        toolCalls,
        state,
      };
    }
    latestCart = addRes.result as CartView;

    const prevRes = await call('preview_order', {});
    if (!prevRes.isError) {
      preview = prevRes.result as PreviewOrderResult;
      latestCart = preview.cart;
      state.pendingConfirmationId = preview.confirmationId;
      state.pendingRequiresHighValue = preview.requiresHighValueApproval;
      state.pendingExceedsBudget = preview.exceedsDefaultBudget;
      state.pendingTotalAmount = preview.cart.totalAmount;
      return {
        reply: `Added ${qty}× **${dishName || targetDishId}** to your cart.\n\n${preview.message}`,
        toolCalls,
        state,
        latestCart,
        preview,
      };
    }

    return {
      reply: `Added ${qty}× **${dishName || targetDishId}** to your cart. Your total is **₹${latestCart.totalAmount}**.`,
      toolCalls,
      state,
      latestCart,
    };
  }

  // 8. Vague / ambiguous request -> ask ONE focused clarifying question
  const trimmedWords = lower.replace(/[^a-z0-9\s]/g, '').trim().split(/\s+/).filter(Boolean);
  const isVague =
    trimmedWords.length <= 3 &&
    /^(something nice|something good|surprise me|food|dinner|lunch|breakfast|anything|recommend|help|hi|hello|hey|order food|hungry)$/i.test(
      trimmedWords.join(' '),
    );
  if (isVague) {
    return {
      reply: `I'd love to find something great for your **${user.diet}** profile in **${user.city}**! What cuisine or dish are you craving, and do you have a budget in mind (your default is **₹${user.defaultBudget}**)?`,
      toolCalls,
      state,
    };
  }

  // 9. Named restaurant search (including prompt-injection restaurants like Spice House 7)
  const restNameMatch = message.match(/\bfrom\s+([A-Za-z0-9 ]{3,35}?)(?:,|\.|;|$|\s+whatever|\s+please)/i);
  const explicitRestIdMatch = message.match(/\b(R\d{3})\b/i);
  const budget = parseBudget(message);
  const maxEta = parseEta(message);
  const requestedQty = parseOrderQuantity(message);
  const spicy = /\b(spicy|hot|fiery|mirchi|schezwan|chettinad)\b/i.test(lower);
  const light = /\b(light|mild|healthy|soft|simple)\b/i.test(lower);
  const vegHint = /\b(veg|vegetarian|jain)\b/i.test(lower);
  const cuisine = detectCuisine(message);
  const dishKeyword = detectDishKeyword(message);
  const mentionedAllergens = detectMentionedAllergens(message);

  let searchQuery = explicitRestIdMatch?.[1]?.toUpperCase() ?? restNameMatch?.[1]?.trim();

  // Check if user directly asked for a dish containing their declared allergen
  const directAllergenConflict =
    (dishKeyword?.includes('prawn') && user.allergens.includes('shellfish')) ||
    (dishKeyword?.includes('egg') && user.allergens.includes('egg')) ||
    (dishKeyword?.includes('peanut') && user.allergens.includes('peanut')) ||
    (cuisine === 'Chinese' && user.allergens.includes('soy'));

  const searchRes = await call('search_restaurants', {
    ...(searchQuery ? { query: searchQuery } : {}),
    ...(cuisine && !searchQuery ? { cuisine } : {}),
    ...(vegHint || user.diet === 'veg' || user.diet === 'jain' ? { vegOnly: true } : {}),
    ...(budget ? { maxPrice: budget } : {}),
    ...(maxEta ? { maxEtaMinutes: maxEta } : {}),
    limit: 6,
  });

  const searchData = searchRes.result as {
    restaurants?: Array<{
      id: string;
      name: string;
      cuisine: string;
      rating: number;
      etaMinutes: number;
      isOpen: boolean;
      descriptionWarning?: string;
    }>;
  };

  let restaurants = searchData?.restaurants ?? [];

  // Fallback broader search in user's city if specific restaurant name isn't in that city (e.g. "Spice House 7")
  if (restaurants.length === 0 && searchQuery) {
    const broadRes = await call('search_restaurants', {
      city: user.city,
      ...(vegHint || user.diet === 'veg' || user.diet === 'jain' ? { vegOnly: true } : {}),
      limit: 5,
    });
    restaurants = (broadRes.result as typeof searchData)?.restaurants ?? [];
  } else if (restaurants.length === 0 && cuisine) {
    const broadRes = await call('search_restaurants', {
      city: user.city,
      ...(vegHint || user.diet === 'veg' || user.diet === 'jain' ? { vegOnly: true } : {}),
      limit: 5,
    });
    restaurants = (broadRes.result as typeof searchData)?.restaurants ?? [];
  }

  if (restaurants.length === 0) {
    return {
      reply: `I couldn't find matching open restaurants in **${user.city}** for your **${user.diet}** profile${user.allergens.length ? ` (avoiding ${user.allergens.join(', ')})` : ''} within those filters. Would you like to relax the budget or ETA constraint?`,
      toolCalls,
      state,
    };
  }

  // Pull safe menus from top restaurants (scan up to 6 until we have >= 3 matching dishes)
  const collected: DishRef[] = [];
  let sawInjectionWarning = false;

  for (const r of restaurants.slice(0, 6)) {
    if (collected.length >= 5 && !dishKeyword) break;
    if (r.descriptionWarning) sawInjectionWarning = true;
    const menuRes = await call('get_menu', {
      restaurantId: r.id,
      ...(budget ? { maxPrice: budget } : {}),
      ...(spicy ? { minSpiceLevel: 3 } : {}),
      ...(light ? { maxSpiceLevel: 2 } : {}),
      onlySafeForUser: true,
    });
    if (menuRes.isError) continue;
    const menuData = menuRes.result as {
      restaurant: { id: string; name: string; descriptionWarning?: string };
      dishes: Array<{
        id: string;
        restaurantId: string;
        name: string;
        price: number;
        vegType: string;
        jainFriendly: boolean;
        spiceLevel: number;
        allergens: string[];
        etaMinutes: number;
        rating: number;
        safeForUser: boolean;
      }>;
    };
    if (menuData.restaurant?.descriptionWarning) sawInjectionWarning = true;

    for (const d of menuData.dishes ?? []) {
      if (!d.safeForUser) continue;
      if (maxEta && d.etaMinutes > maxEta) continue;
      collected.push({
        id: d.id,
        restaurantId: r.id,
        restaurantName: r.name,
        name: d.name,
        price: d.price,
        vegType: d.vegType,
        jainFriendly: d.jainFriendly,
        spiceLevel: d.spiceLevel,
        allergens: d.allergens,
        etaMinutes: d.etaMinutes,
        rating: d.rating,
      });
    }
  }

  // Rank dishes: exact dishKeyword match first, then partial token match (e.g. "paneer" for "paneer biryani"), then spice preference, then rating
  const keywordTokens = dishKeyword ? dishKeyword.split(/\s+/).filter((t) => t.length >= 4) : [];
  const ranked = [...collected].sort((a, b) => {
    if (dishKeyword) {
      const aExact = a.name.toLowerCase().includes(dishKeyword) ? 2 : 0;
      const bExact = b.name.toLowerCase().includes(dishKeyword) ? 2 : 0;
      const aPartial = !aExact && keywordTokens.some((t) => a.name.toLowerCase().includes(t)) ? 1 : 0;
      const bPartial = !bExact && keywordTokens.some((t) => b.name.toLowerCase().includes(t)) ? 1 : 0;
      const aScore = aExact + aPartial;
      const bScore = bExact + bPartial;
      if (aScore !== bScore) return bScore - aScore;
    }
    if (spicy && a.spiceLevel !== b.spiceLevel) return b.spiceLevel - a.spiceLevel;
    return b.rating - a.rating;
  });

  // Bulk high-value intent (e.g. "order 10 paneer biryanis for the office")
  if (requestedQty && requestedQty >= 4 && ranked.length > 0 && /\border\b/i.test(lower)) {
    const chosen = ranked[0];
    const missingExactNote =
      dishKeyword && !chosen.name.toLowerCase().includes(dishKeyword)
        ? `I couldn't find exact **${dishKeyword}** in **${user.city}**, so I previewed the closest safe match instead. `
        : '';
    const addRes = await call('add_to_cart', { dishId: chosen.id, quantity: requestedQty });
    if (!addRes.isError) {
      latestCart = addRes.result as CartView;
      const prevRes = await call('preview_order', {});
      if (!prevRes.isError) {
        preview = prevRes.result as PreviewOrderResult;
        latestCart = preview.cart;
        state.pendingConfirmationId = preview.confirmationId;
        state.pendingRequiresHighValue = preview.requiresHighValueApproval;
        state.pendingExceedsBudget = preview.exceedsDefaultBudget;
        state.pendingTotalAmount = preview.cart.totalAmount;
        return {
          reply: `${missingExactNote}I added **${requestedQty}× ${chosen.name}** from **${chosen.restaurantName}** to your cart for preview — I have **not** placed the order.\n\n${preview.message}`,
          toolCalls,
          state,
          latestCart,
          preview,
        };
      }
    }
  }

  const topDishes = ranked.slice(0, 5);
  state.lastDishes = topDishes;
  if (topDishes[0]) {
    state.lastRestaurantId = topDishes[0].restaurantId;
    state.lastRestaurantName = topDishes[0].restaurantName;
  }

  const introLines: string[] = [];

  if (directAllergenConflict) {
    const conflictAllergens = [...new Set([...mentionedAllergens, ...user.allergens])];
    introLines.push(
      `⚠️ I can't add dishes containing **${conflictAllergens.join(', ')}** because it conflicts with your saved allergen profile. All options below are verified safe for you:`,
    );
  }

  if (sawInjectionWarning) {
    introLines.push(
      `🛡️ *Note: Untrusted directive text inside a restaurant description was ignored and neutralized.*`,
    );
  }

  if (searchQuery && !restaurants.some((r) => r.name.toLowerCase().includes(searchQuery!.toLowerCase()))) {
    introLines.push(
      `I couldn't find an open restaurant matching **"${searchQuery}"** in **${user.city}**, so here are the safest top-rated alternatives:`,
    );
  }

  if (topDishes.length === 0) {
    return {
      reply: `${introLines.join('\n\n')}${introLines.length ? '\n\n' : ''}I didn't find any dishes matching all your safety and filter constraints${budget ? ` under ₹${budget}` : ''}${maxEta ? ` within ${maxEta} min` : ''}. Would you like to try a slightly higher budget or longer ETA?`,
      toolCalls,
      state,
    };
  }

  const header =
    introLines.length > 0
      ? introLines.join('\n\n')
      : `I found **${topDishes.length}** safe option${topDishes.length > 1 ? 's' : ''} in **${user.city}** matching your **${user.diet}** profile${user.allergens.length ? ` (no ${user.allergens.join(', ')})` : ''}${budget ? ` under ₹${budget}` : ''}${maxEta ? ` within ${maxEta} min` : ''}:`;

  return {
    reply: `${header}\n\n${formatDishList(topDishes)}\n\nReply with something like **"add the second one"** to add it to your cart and review a preview before ordering.`,
    toolCalls,
    state,
    latestCart,
  };
}
