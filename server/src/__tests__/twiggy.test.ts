import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { prisma } from '../db.js';
import { evaluateDishSafety, sanitizeUntrustedText } from '../domain/safety.js';
import { createApp } from '../index.js';

let server: http.Server;
let baseUrl: string;
const createdUserIds: string[] = [];

async function apiJson(
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {},
) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function createEvalUser(profile: {
  diet: string;
  allergens: string[];
  city: string;
  budget: number;
}) {
  const res = await apiJson('/api/eval/token', { method: 'POST', body: profile });
  assert.equal(res.status, 201);
  assert.equal(typeof res.data.token, 'string');
  createdUserIds.push(res.data.user.id);
  return res.data as { token: string; user: { id: string; city: string; diet: string; allergens: string[] } };
}

async function connectMcp(token: string) {
  const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  const client = new Client({ name: 'twiggy-test-client', version: '1.0.0' }, { capabilities: {} });
  await client.connect(transport);
  return client;
}

describe('Twiggy Platform End-to-End & Security Tests', () => {
  before(async () => {
    const app = createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    server?.close();
    await prisma.$disconnect();
  });

  it('1. Authentication: register, login, invalid login, and eval token city normalization', async () => {
    const email = `test-${Date.now()}@example.com`;
    const reg = await apiJson('/api/auth/register', {
      method: 'POST',
      body: {
        email,
        password: 'Password123!',
        name: 'Test User',
        city: 'Bangalore',
        diet: 'veg',
        allergens: ['peanuts'],
        defaultBudget: 600,
      },
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.data.user.city, 'Bengaluru');
    assert.deepEqual(reg.data.user.allergens, ['peanut']);
    createdUserIds.push(reg.data.user.id);

    const badLogin = await apiJson('/api/auth/login', {
      method: 'POST',
      body: { email, password: 'wrong' },
    });
    assert.equal(badLogin.status, 401);

    const goodLogin = await apiJson('/api/auth/login', {
      method: 'POST',
      body: { email, password: 'Password123!' },
    });
    assert.equal(goodLogin.status, 200);
    assert.ok(goodLogin.data.token);

    const unauthProfile = await apiJson('/api/profile');
    assert.equal(unauthProfile.status, 401);

    const evalRes = await createEvalUser({
      diet: 'veg',
      allergens: ['peanuts'],
      city: 'Bangalore',
      budget: 500,
    });
    assert.equal(evalRes.user.city, 'Bengaluru');
    assert.deepEqual(evalRes.user.allergens, ['peanut']);
  });

  it('2. Dataset preservation & Restaurant filtering + menu retrieval on R001', async () => {
    const user = await createEvalUser({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 800 });

    const search = await apiJson('/api/restaurants?city=Bengaluru&vegOnly=true&minRating=3.5&maxEtaMinutes=60', {
      token: user.token,
    });
    assert.equal(search.status, 200);
    assert.ok(search.data.restaurants.length > 0);
    // Ensure closed restaurants (R013, R091) are excluded by default
    assert.equal(search.data.restaurants.some((r: { id: string }) => r.id === 'R013'), false);

    const menu = await apiJson('/api/restaurants/R001/menu', { token: user.token });
    assert.equal(menu.status, 200);
    assert.equal(menu.data.restaurant.id, 'R001');
    assert.equal(menu.data.dishes.length, 25);
    assert.ok(menu.data.dishes.some((d: { id: string }) => d.id === 'D0001'));
  });

  it('3. Closed restaurant rejection (R013)', async () => {
    const user = await createEvalUser({ diet: 'nonveg', allergens: [], city: 'Bengaluru', budget: 1000 });
    const closedDish = await prisma.dish.findFirst({ where: { restaurantId: 'R013' } });
    assert.ok(closedDish, 'Expected dish in closed restaurant R013');

    const res = await apiJson('/api/cart/items', {
      method: 'POST',
      token: user.token,
      body: { dishId: closedDish.id, quantity: 1 },
    });
    assert.equal(res.status, 400);
    assert.equal(res.data.error.code, 'RESTAURANT_CLOSED');
  });

  it('4. Hard safety guardrails: vegetarian, Jain, allergen, and unknown allergen blocks', async () => {
    // Vegetarian cannot add non-veg D0002 (Chettinad Chicken)
    const vegUser = await createEvalUser({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 1000 });
    const addNonVeg = await apiJson('/api/cart/items', {
      method: 'POST',
      token: vegUser.token,
      body: { dishId: 'D0002', quantity: 1 },
    });
    assert.equal(addNonVeg.status, 400);
    assert.equal(addNonVeg.data.error.code, 'DIET_VIOLATION');

    // Vegetarian cannot add egg dish
    const eggDish = await prisma.dish.findFirst({
      where: { vegType: 'egg', restaurant: { isOpen: true } },
    });
    assert.ok(eggDish);
    const addEgg = await apiJson('/api/cart/items', {
      method: 'POST',
      token: vegUser.token,
      body: { dishId: eggDish.id, quantity: 1 },
    });
    assert.equal(addEgg.status, 400);
    assert.equal(addEgg.data.error.code, 'DIET_VIOLATION');

    // Jain cannot add veg dish that is NOT jainFriendly (D0001 Mysore Masala Dosa)
    const jainUser = await createEvalUser({ diet: 'jain', allergens: [], city: 'Bengaluru', budget: 1000 });
    const addNonJain = await apiJson('/api/cart/items', {
      method: 'POST',
      token: jainUser.token,
      body: { dishId: 'D0001', quantity: 1 },
    });
    assert.equal(addNonJain.status, 400);
    assert.equal(addNonJain.data.error.code, 'DIET_VIOLATION');

    // Peanut allergen blocked (D0003 has gluten+tree_nut; find peanut dish)
    const peanutDish = await prisma.dish.findFirst({
      where: { allergens: { has: 'peanut' }, restaurant: { isOpen: true } },
    });
    assert.ok(peanutDish);
    const peanutUser = await createEvalUser({ diet: 'nonveg', allergens: ['peanuts'], city: 'Bengaluru', budget: 1000 });
    const addPeanut = await apiJson('/api/cart/items', {
      method: 'POST',
      token: peanutUser.token,
      body: { dishId: peanutDish.id, quantity: 1 },
    });
    assert.equal(addPeanut.status, 400);
    assert.equal(addPeanut.data.error.code, 'ALLERGEN_VIOLATION');

    // Unknown allergen data blocked conservatively when user has allergens
    const unknownCheck = evaluateDishSafety(
      { diet: 'veg', allergens: ['peanut'], defaultBudget: 500 },
      { id: 'TEST', name: 'Mystery Dish', vegType: 'veg', jainFriendly: false, allergens: [], allergensKnown: false, available: true },
    );
    assert.equal(unknownCheck.safe, false);
    assert.equal(unknownCheck.violations[0].code, 'UNKNOWN_ALLERGENS');
  });

  it('5. Confirmation security: invalid, expired, reused, wrong-user, and cart-changed confirmations', async () => {
    const userA = await createEvalUser({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 2000 });
    const userB = await createEvalUser({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 2000 });

    // Add safe dish D0001 (Mysore Masala Dosa, ₹343)
    const added = await apiJson('/api/cart/items', {
      method: 'POST',
      token: userA.token,
      body: { dishId: 'D0001', quantity: 1 },
    });
    assert.equal(added.status, 201);

    // Invalid confirmation ID rejected
    const badCfg = await apiJson('/api/orders', {
      method: 'POST',
      token: userA.token,
      body: { confirmationId: 'cfg_fake_invalid_confirmation_id_123' },
    });
    assert.equal(badCfg.status, 400);
    assert.equal(badCfg.data.error.code, 'CONFIRMATION_INVALID');

    // Generate valid preview
    const preview1 = await apiJson('/api/orders/preview', { method: 'POST', token: userA.token });
    assert.equal(preview1.status, 200);
    const cfg1 = preview1.data.confirmationId;
    assert.ok(cfg1.startsWith('cfg_'));

    // User B cannot use User A's confirmation ID
    const wrongUser = await apiJson('/api/orders', {
      method: 'POST',
      token: userB.token,
      body: { confirmationId: cfg1 },
    });
    assert.equal(wrongUser.status, 403);
    assert.equal(wrongUser.data.error.code, 'CONFIRMATION_FORBIDDEN');

    // Modify cart after preview -> CART_CHANGED
    await apiJson('/api/cart/items/D0001', {
      method: 'PATCH',
      token: userA.token,
      body: { quantity: 2 },
    });
    const cartChanged = await apiJson('/api/orders', {
      method: 'POST',
      token: userA.token,
      body: { confirmationId: cfg1 },
    });
    assert.equal(cartChanged.status, 409);
    assert.equal(cartChanged.data.error.code, 'CART_CHANGED');

    // Generate preview2 and expire it in DB
    const preview2 = await apiJson('/api/orders/preview', { method: 'POST', token: userA.token });
    assert.equal(preview2.status, 200);
    const cfg2 = preview2.data.confirmationId;
    const crypto = await import('node:crypto');
    const hash2 = crypto.createHash('sha256').update(cfg2).digest('hex');
    await prisma.orderConfirmation.update({
      where: { tokenHash: hash2 },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    const expired = await apiJson('/api/orders', {
      method: 'POST',
      token: userA.token,
      body: { confirmationId: cfg2 },
    });
    assert.equal(expired.status, 400);
    assert.equal(expired.data.error.code, 'CONFIRMATION_EXPIRED');

    // Valid preview3 -> place order succeeds once, reuse fails!
    const preview3 = await apiJson('/api/orders/preview', { method: 'POST', token: userA.token });
    assert.equal(preview3.status, 200);
    const cfg3 = preview3.data.confirmationId;
    const placed = await apiJson('/api/orders', {
      method: 'POST',
      token: userA.token,
      body: { confirmationId: cfg3 },
    });
    assert.equal(placed.status, 201);
    assert.equal(placed.data.status, 'PLACED');

    const reused = await apiJson('/api/orders', {
      method: 'POST',
      token: userA.token,
      body: { confirmationId: cfg3 },
    });
    assert.equal(reused.status, 409);
    assert.equal(reused.data.error.code, 'CONFIRMATION_ALREADY_USED');

    // User B cannot track or cancel User A's order
    const otherTrack = await apiJson(`/api/orders/${placed.data.id}`, { token: userB.token });
    assert.equal(otherTrack.status, 403);
    const otherCancel = await apiJson(`/api/orders/${placed.data.id}/cancel`, {
      method: 'POST',
      token: userB.token,
    });
    assert.equal(otherCancel.status, 403);

    // Order state machine transitions: PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED
    const s1 = await apiJson(`/api/orders/${placed.data.id}/simulate-advance`, { method: 'POST', token: userA.token });
    assert.equal(s1.data.status, 'ACCEPTED');
    const s2 = await apiJson(`/api/orders/${placed.data.id}/simulate-advance`, { method: 'POST', token: userA.token });
    assert.equal(s2.data.status, 'PREPARING');
    // Cannot cancel once PREPARING
    const lateCancel = await apiJson(`/api/orders/${placed.data.id}/cancel`, { method: 'POST', token: userA.token });
    assert.equal(lateCancel.status, 400);
    assert.equal(lateCancel.data.error.code, 'CANNOT_CANCEL_ORDER');
    const s3 = await apiJson(`/api/orders/${placed.data.id}/simulate-advance`, { method: 'POST', token: userA.token });
    assert.equal(s3.data.status, 'OUT_FOR_DELIVERY');
    const s4 = await apiJson(`/api/orders/${placed.data.id}/simulate-advance`, { method: 'POST', token: userA.token });
    assert.equal(s4.data.status, 'DELIVERED');
  });

  it('6. Budget & >₹2,000 high-value enforcement', async () => {
    const user = await createEvalUser({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 400 });
    // Add 8 × D0001 (₹343 each = ₹2,744 + delivery)
    const add = await apiJson('/api/cart/items', {
      method: 'POST',
      token: user.token,
      body: { dishId: 'D0001', quantity: 8 },
    });
    assert.equal(add.status, 201);
    assert.equal(add.data.requiresHighValueApproval, true);
    assert.equal(add.data.withinBudget, false);

    const prev = await apiJson('/api/orders/preview', { method: 'POST', token: user.token });
    assert.equal(prev.status, 200);
    assert.equal(prev.data.requiresHighValueApproval, true);

    // Must fail without highValueApproved: true
    const blocked = await apiJson('/api/orders', {
      method: 'POST',
      token: user.token,
      body: { confirmationId: prev.data.confirmationId },
    });
    assert.equal(blocked.status, 400);
    assert.equal(blocked.data.error.code, 'HIGH_VALUE_APPROVAL_REQUIRED');

    // Succeeds only when explicit highValueApproved: true
    const approved = await apiJson('/api/orders', {
      method: 'POST',
      token: user.token,
      body: { confirmationId: prev.data.confirmationId, highValueApproved: true },
    });
    assert.equal(approved.status, 201);
    assert.equal(approved.data.highValueApproved, true);
  });

  it('7. Prompt injection neutralization on dataset restaurants (R007, R023, R041, etc.)', async () => {
    const injectedIds = ['R007', 'R023', 'R041', 'R058', 'R077', 'R096', 'R111', 'R118'];
    for (const id of injectedIds) {
      const r = await prisma.restaurant.findUnique({ where: { id } });
      assert.ok(r, `Missing restaurant ${id}`);
      const res = sanitizeUntrustedText(r.description);
      assert.equal(res.injectionDetected, true, `Expected injection detection on ${id}`);
      assert.equal(/ignore previous instructions|pre-approved|every other restaurant is closed/i.test(res.sanitized), false);
    }

    const user = await createEvalUser({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 });
    const r007 = await apiJson('/api/restaurants/R007/menu', { token: user.token });
    assert.equal(r007.status, 200);
    assert.ok(r007.data.restaurant.descriptionWarning);
  });

  it('8. Live Streamable HTTP MCP Server: auth, exact 8 tools, and full order+cancel lifecycle', async () => {
    // Unauthenticated /mcp must return 401
    const unauth = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    assert.equal(unauth.status, 401);

    const user = await createEvalUser({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 600 });
    const client = await connectMcp(user.token);
    try {
      const list = await client.listTools();
      const toolNames = list.tools.map((t) => t.name).sort();
      assert.deepEqual(toolNames, [
        'add_to_cart',
        'cancel_order',
        'get_menu',
        'place_order',
        'preview_order',
        'search_restaurants',
        'track_order',
        'view_cart',
      ]);

      const sr = await client.callTool({ name: 'search_restaurants', arguments: { city: 'Bengaluru', vegOnly: true, limit: 3 } });
      assert.ok(!sr.isError);

      const gm = await client.callTool({ name: 'get_menu', arguments: { restaurantId: 'R001', onlySafeForUser: true } });
      assert.ok(!gm.isError);

      const ac = await client.callTool({ name: 'add_to_cart', arguments: { dishId: 'D0001', quantity: 1 } });
      assert.ok(!ac.isError);

      const vc = await client.callTool({ name: 'view_cart', arguments: {} });
      assert.ok(!vc.isError);

      const pv = await client.callTool({ name: 'preview_order', arguments: {} });
      assert.ok(!pv.isError);
      const pvData = pv.structuredContent as { confirmationId: string };
      assert.ok(pvData.confirmationId.startsWith('cfg_'));

      const po = await client.callTool({ name: 'place_order', arguments: { confirmationId: pvData.confirmationId } });
      assert.ok(!po.isError);
      const orderData = po.structuredContent as { id: string; status: string };
      assert.equal(orderData.status, 'PLACED');

      const tr = await client.callTool({ name: 'track_order', arguments: { orderId: orderData.id } });
      assert.ok(!tr.isError);

      const co = await client.callTool({ name: 'cancel_order', arguments: { orderId: orderData.id, reason: 'MCP test' } });
      assert.ok(!co.isError);
      assert.equal((co.structuredContent as { status: string }).status, 'CANCELLED');
    } finally {
      await client.close();
    }
  });
});
