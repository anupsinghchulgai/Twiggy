import type {
  CartView,
  ChatMessage,
  ConversationSummary,
  OrderPreview,
  OrderView,
  RestaurantSummary,
  UserProfile,
} from '../types';

const API_BASE = import.meta.env.VITE_API_BASE_URL || '';
const TOKEN_KEY = 'twiggy_jwt_token';

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

export class ApiError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = data?.error;
    throw new ApiError(
      err?.code || 'REQUEST_FAILED',
      err?.message || `Request failed with status ${res.status}`,
      res.status,
    );
  }
  return data as T;
}

export const api = {
  // Auth & Profile
  register: (payload: {
    email: string;
    password: string;
    name: string;
    address?: string;
    city: string;
    diet: string;
    allergens: string[];
    defaultBudget: number;
  }) => request<{ token: string; user: UserProfile }>('/api/auth/register', { method: 'POST', body: JSON.stringify(payload) }),

  login: (payload: { email: string; password: string }) =>
    request<{ token: string; user: UserProfile }>('/api/auth/login', { method: 'POST', body: JSON.stringify(payload) }),

  getProfile: () => request<{ user: UserProfile }>('/api/profile'),

  updateProfile: (payload: Partial<UserProfile>) =>
    request<{ user: UserProfile }>('/api/profile', { method: 'PUT', body: JSON.stringify(payload) }),

  // Restaurants
  searchRestaurants: (params: Record<string, string | number | boolean | undefined> = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== '') qs.set(k, String(v));
    });
    return request<{ restaurants: RestaurantSummary[]; totalMatches: number; city: string }>(
      `/api/restaurants?${qs.toString()}`,
    );
  },

  // Cart
  getCart: () => request<CartView>('/api/cart'),

  addToCart: (dishId: string, quantity = 1) =>
    request<CartView>('/api/cart/items', { method: 'POST', body: JSON.stringify({ dishId, quantity }) }),

  updateCartQuantity: (dishId: string, quantity: number) =>
    request<CartView>(`/api/cart/items/${encodeURIComponent(dishId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ quantity }),
    }),

  removeFromCart: (dishId: string) =>
    request<CartView>(`/api/cart/items/${encodeURIComponent(dishId)}`, { method: 'DELETE' }),

  clearCart: () => request<CartView>('/api/cart', { method: 'DELETE' }),

  // Orders
  previewOrder: () => request<OrderPreview>('/api/orders/preview', { method: 'POST' }),

  placeOrder: (payload: {
    confirmationId: string;
    userConfirmed?: boolean;
    highValueApproved?: boolean;
    budgetOverrideApproved?: boolean;
  }) => request<OrderView>('/api/orders', { method: 'POST', body: JSON.stringify(payload) }),

  listOrders: () => request<{ orders: OrderView[] }>('/api/orders'),

  getOrder: (orderId: string) => request<OrderView>(`/api/orders/${encodeURIComponent(orderId)}`),

  cancelOrder: (orderId: string, reason?: string) =>
    request<OrderView>(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  advanceOrder: (orderId: string) =>
    request<OrderView>(`/api/orders/${encodeURIComponent(orderId)}/simulate-advance`, {
      method: 'POST',
    }),

  // Conversations & Agent Mode
  getAgentMode: () =>
    request<{ mode: string; model: string; mcpServerUrl: string }>('/api/chat/mode'),

  listConversations: () => request<{ conversations: ConversationSummary[] }>('/api/conversations'),

  createConversation: (title?: string) =>
    request<{ conversation: ConversationSummary }>('/api/conversations', {
      method: 'POST',
      body: JSON.stringify({ title }),
    }),

  getConversation: (id: string) =>
    request<{ conversation: ConversationSummary & { messages: ChatMessage[] } }>(
      `/api/conversations/${encodeURIComponent(id)}`,
    ),

  deleteConversation: (id: string) =>
    request<{ deleted: boolean }>(`/api/conversations/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};

export interface StreamCallbacks {
  onEvent: (event: string, data: unknown) => void;
  onError?: (err: Error) => void;
}

/**
 * Streams Genie responses from POST /api/chat/stream using Server-Sent Events parsing over fetch().
 */
export async function streamChatMessage(
  payload: {
    conversationId?: string;
    message: string;
    explicitConfirmation?: {
      confirmationId: string;
      highValueApproved?: boolean;
      budgetOverrideApproved?: boolean;
    };
  },
  callbacks: StreamCallbacks,
): Promise<void> {
  const token = getStoredToken();
  const res = await fetch(`${API_BASE}/api/chat/stream`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok || !res.body) {
    const errText = await res.text().catch(() => 'Stream failed');
    throw new Error(errText || `HTTP ${res.status}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const chunks = buffer.split('\n\n');
    buffer = chunks.pop() ?? '';

    for (const chunk of chunks) {
      const lines = chunk.split('\n');
      let eventName = 'message';
      let dataStr = '';
      for (const line of lines) {
        if (line.startsWith('event:')) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataStr += line.slice(5).trim();
        }
      }
      if (!dataStr) continue;
      try {
        const parsed = JSON.parse(dataStr);
        callbacks.onEvent(eventName, parsed);
      } catch {
        callbacks.onEvent(eventName, dataStr);
      }
    }
  }
}
