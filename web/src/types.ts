export type Diet = 'veg' | 'nonveg' | 'jain' | 'eggetarian';
export type OrderStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  address: string;
  city: string;
  lat: number | null;
  lng: number | null;
  diet: Diet;
  allergens: string[];
  defaultBudget: number;
  isEvalUser: boolean;
  createdAt: string;
}

export interface CartItemView {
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
}

export interface CartView {
  restaurant: {
    id: string;
    name: string;
    city: string;
    isOpen: boolean;
    rating: number;
  } | null;
  items: CartItemView[];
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

export interface OrderPreview {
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

export interface OrderEvent {
  status: OrderStatus;
  note: string | null;
  createdAt: string;
}

export interface OrderItem {
  dishId: string;
  dishName: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
}

export interface OrderView {
  id: string;
  status: OrderStatus;
  restaurantId: string;
  restaurantName: string;
  deliveryAddress: string;
  subtotal: number;
  deliveryFee: number;
  totalAmount: number;
  etaMinutes: number;
  distanceKm: number;
  highValueApproved: boolean;
  createdAt: string;
  statusUpdatedAt: string;
  cancelledAt: string | null;
  items: OrderItem[];
  events: OrderEvent[];
}

export interface ToolCallRecord {
  tool: string;
  args: Record<string, unknown>;
  durationMs: number;
  isError: boolean;
  result: unknown;
}

export interface ConversationSummary {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  _count?: { messages: number };
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  toolCallsJson?: ToolCallRecord[] | null;
  previewJson?: OrderPreview | null;
  orderJson?: OrderView | null;
  createdAt?: string;
}

export interface RestaurantSummary {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  descriptionWarning?: string;
  rating: number;
  openHours: string;
  isOpen: boolean;
  priceBand: number;
  distanceKm: number;
  etaMinutes: number;
  minSafeDishPrice: number | null;
  matchingDishCount: number;
}
