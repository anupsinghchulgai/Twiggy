import { GoogleGenAI, Type, type Content, type FunctionDeclaration } from '@google/genai';
import type { Prisma, User } from '@prisma/client';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { runFallbackPlanner, type ConversationState } from './fallbackPlanner.js';
import { connectUserMcpClient, type McpToolCallRecord } from './mcpClient.js';
import { buildGenieSystemPrompt } from './systemPrompt.js';
import type { CartView } from '../services/cartService.js';
import type { PreviewOrderResult } from '../services/orderService.js';

export interface GenieTurnInput {
  user: User;
  bearerToken: string;
  conversationId?: string;
  userMessage: string;
  explicitConfirmation?: {
    confirmationId: string;
    highValueApproved?: boolean;
    budgetOverrideApproved?: boolean;
  };
  emit: (event: string, data: unknown) => void;
}

export interface GenieTurnResult {
  conversationId: string;
  reply: string;
  mode: 'gemini' | 'deterministic-fallback';
  toolCalls: McpToolCallRecord[];
  latencyMs: number;
  estimatedTokens: number;
  estimatedCostUsd: number;
  latestCart?: CartView;
  preview?: PreviewOrderResult;
  order?: Record<string, unknown>;
}

/**
 * Gemini function declarations mirroring the exact 8 MCP tools.
 * Execution ALWAYS goes through `mcpClient.callTool(...)` over `/mcp`.
 */
const GEMINI_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'search_restaurants',
    description: 'Search open Twiggy restaurants filtered by city, cuisine, veg availability, price, rating, and ETA.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING },
        cuisine: { type: Type.STRING },
        city: { type: Type.STRING },
        vegOnly: { type: Type.BOOLEAN },
        maxPrice: { type: Type.INTEGER },
        minRating: { type: Type.NUMBER },
        maxEtaMinutes: { type: Type.INTEGER },
        includeClosed: { type: Type.BOOLEAN },
        limit: { type: Type.INTEGER },
      },
    },
  },
  {
    name: 'get_menu',
    description: 'Retrieve dishes for a restaurant ID (e.g. R001) with safety annotations for the user profile.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        restaurantId: { type: Type.STRING },
        query: { type: Type.STRING },
        maxPrice: { type: Type.INTEGER },
        minSpiceLevel: { type: Type.INTEGER },
        maxSpiceLevel: { type: Type.INTEGER },
        onlySafeForUser: { type: Type.BOOLEAN },
      },
      required: ['restaurantId'],
    },
  },
  {
    name: 'add_to_cart',
    description: 'Add a dish ID (e.g. D0001) to the authenticated user cart. Rejects unsafe dishes and closed restaurants.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        dishId: { type: Type.STRING },
        quantity: { type: Type.INTEGER },
      },
      required: ['dishId'],
    },
  },
  {
    name: 'view_cart',
    description: 'View the authenticated user current cart, totals, ETA, and budget warnings.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'preview_order',
    description: 'Validate cart and issue a server-side confirmationId required by place_order.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'place_order',
    description: 'Place an order ONLY after explicit user confirmation using confirmationId from preview_order.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        confirmationId: { type: Type.STRING },
        userConfirmed: { type: Type.BOOLEAN },
        highValueApproved: { type: Type.BOOLEAN },
        budgetOverrideApproved: { type: Type.BOOLEAN },
      },
      required: ['confirmationId'],
    },
  },
  {
    name: 'track_order',
    description: 'Track status and timeline events for an order owned by the user.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        orderId: { type: Type.STRING },
      },
      required: ['orderId'],
    },
  },
  {
    name: 'cancel_order',
    description: 'Cancel an eligible order owned by the user.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        orderId: { type: Type.STRING },
        reason: { type: Type.STRING },
      },
      required: ['orderId'],
    },
  },
];

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function streamTextChunks(text: string, emit: (event: string, data: unknown) => void): void {
  const words = text.split(/(\s+)/);
  for (let i = 0; i < words.length; i += 4) {
    emit('token', { text: words.slice(i, i + 4).join('') });
  }
}

export async function runGenieTurn(input: GenieTurnInput): Promise<GenieTurnResult> {
  const startedAt = Date.now();
  const { user, bearerToken, userMessage, emit } = input;

  // Ensure conversation belongs to authenticated user
  let conversation;
  if (input.conversationId) {
    conversation = await prisma.conversation.findFirst({
      where: { id: input.conversationId, userId: user.id },
      include: { messages: { orderBy: { createdAt: 'asc' }, take: 20 } },
    });
  }
  if (!conversation) {
    const title = userMessage.slice(0, 48) + (userMessage.length > 48 ? '…' : '');
    conversation = await prisma.conversation.create({
      data: { userId: user.id, title },
      include: { messages: true },
    });
  }

  emit('conversation', { conversationId: conversation.id, title: conversation.title });

  // Persist user message
  await prisma.message.create({
    data: {
      conversationId: conversation.id,
      role: 'user',
      content: userMessage,
    },
  });

  const mode: 'gemini' | 'deterministic-fallback' = config.hasGemini
    ? 'gemini'
    : 'deterministic-fallback';

  emit('status', { mode, status: 'Connecting to Twiggy MCP server...' });

  const mcp = await connectUserMcpClient(bearerToken, config.MCP_SERVER_URL);
  const toolCalls: McpToolCallRecord[] = [];
  let reply = '';
  let latestCart: CartView | undefined;
  let preview: PreviewOrderResult | undefined;
  let order: Record<string, unknown> | undefined;
  let nextState: ConversationState = ((conversation.stateJson ?? {}) as ConversationState) || {};
  let totalEstimatedTokens = estimateTokens(userMessage);

  try {
    const onToolEvent = (rec: McpToolCallRecord) => {
      emit('tool_result', rec);
      if (!rec.isError) {
        if (rec.tool === 'add_to_cart' || rec.tool === 'view_cart') {
          latestCart = rec.result as CartView;
          emit('cart', latestCart);
        } else if (rec.tool === 'preview_order') {
          preview = rec.result as PreviewOrderResult;
          latestCart = preview.cart;
          emit('cart', latestCart);
          emit('preview', preview);
        } else if (rec.tool === 'place_order' || rec.tool === 'track_order' || rec.tool === 'cancel_order') {
          order = rec.result as Record<string, unknown>;
          emit('order', order);
        }
      }
    };

    if (mode === 'gemini' && !input.explicitConfirmation) {
      // Real Gemini tool-calling loop executing every call via MCP over Streamable HTTP
      const ai = new GoogleGenAI({ apiKey: config.GEMINI_API_KEY });
      const systemInstruction = buildGenieSystemPrompt(user);
      totalEstimatedTokens += estimateTokens(systemInstruction);

      const contents: Content[] = conversation.messages.slice(-12).map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));
      contents.push({ role: 'user', parts: [{ text: userMessage }] });

      const MAX_STEPS = 8;
      for (let step = 0; step < MAX_STEPS; step++) {
        emit('status', { mode, status: step === 0 ? 'Thinking with Gemini...' : 'Analyzing tool results...' });

        const response = await ai.models.generateContent({
          model: config.GEMINI_MODEL,
          contents,
          config: {
            systemInstruction,
            temperature: 0.2,
            tools: [{ functionDeclarations: GEMINI_TOOL_DECLARATIONS }],
          },
        });

        const functionCalls = response.functionCalls ?? [];
        const candidateContent = response.candidates?.[0]?.content;

        if (functionCalls.length === 0) {
          reply = response.text?.trim() || 'I completed your request.';
          totalEstimatedTokens += estimateTokens(reply);
          break;
        }

        if (candidateContent) {
          contents.push(candidateContent);
        }

        const responseParts = [];
        for (const fc of functionCalls) {
          const toolName = fc.name ?? '';
          const args = (fc.args ?? {}) as Record<string, unknown>;
          emit('tool_call', { tool: toolName, args });

          // Safety guard: never allow the LLM to invoke place_order inside the same turn
          // as a preview_order request unless the user explicitly confirmed in this turn.
          const isExplicitTextConfirm = /\b(yes|confirm|place it|place order|go ahead|approve)\b/i.test(userMessage);
          if (toolName === 'place_order' && !isExplicitTextConfirm) {
            const blocked: McpToolCallRecord = {
              tool: toolName,
              args,
              durationMs: 0,
              isError: true,
              result: {
                error: {
                  code: 'EXPLICIT_CONFIRMATION_REQUIRED',
                  message:
                    'Blocked by Genie guardrail: present the preview and wait for explicit user confirmation before calling place_order.',
                },
              },
            };
            toolCalls.push(blocked);
            onToolEvent(blocked);
            responseParts.push({
              functionResponse: { name: toolName, response: blocked.result as Record<string, unknown> },
            });
            continue;
          }

          const rec = await mcp.callTool(toolName, args);
          toolCalls.push(rec);
          onToolEvent(rec);
          totalEstimatedTokens += estimateTokens(JSON.stringify(rec.result));

          responseParts.push({
            functionResponse: {
              name: toolName,
              response: {
                isError: rec.isError,
                data: rec.result,
              },
            },
          });
        }

        contents.push({
          role: 'user',
          parts: responseParts,
        });
      }

      if (!reply) {
        reply = 'I have completed the requested tool steps. How would you like to proceed?';
      }
    } else {
      // Transparent deterministic MCP planner (runs when GEMINI_API_KEY is unset or handling explicit confirmation modal click)
      const planned = await runFallbackPlanner({
        user,
        message: userMessage,
        state: nextState,
        mcp,
        explicitConfirmation: input.explicitConfirmation,
        onToolEvent: (rec) => {
          emit('tool_call', { tool: rec.tool, args: rec.args });
          onToolEvent(rec);
        },
      });
      reply = planned.reply;
      toolCalls.push(...planned.toolCalls);
      nextState = planned.state;
      latestCart = planned.latestCart ?? latestCart;
      preview = planned.preview ?? preview;
      order = planned.order ?? order;
      totalEstimatedTokens += estimateTokens(reply);
    }
  } finally {
    await mcp.close();
  }

  streamTextChunks(reply, emit);

  const latencyMs = Date.now() - startedAt;
  // Rough blended Gemini 2.5 Flash token cost estimate (~$0.30 / 1M tokens)
  const estimatedCostUsd =
    mode === 'gemini' ? Number(((totalEstimatedTokens / 1_000_000) * 0.3).toFixed(6)) : 0;

  await prisma.$transaction([
    prisma.message.create({
      data: {
        conversationId: conversation.id,
        role: 'assistant',
        content: reply,
        toolCallsJson: toolCalls as unknown as Prisma.InputJsonValue,
        previewJson: preview ? (preview as unknown as Prisma.InputJsonValue) : undefined,
        orderJson: order ? (order as unknown as Prisma.InputJsonValue) : undefined,
      },
    }),
    prisma.conversation.update({
      where: { id: conversation.id },
      data: {
        stateJson: nextState as unknown as Prisma.InputJsonValue,
        updatedAt: new Date(),
      },
    }),
  ]);

  const finalPayload = {
    conversationId: conversation.id,
    mode,
    toolCallCount: toolCalls.length,
    latencyMs,
    estimatedTokens: totalEstimatedTokens,
    estimatedCostUsd,
  };
  emit('done', finalPayload);

  return {
    conversationId: conversation.id,
    reply,
    mode,
    toolCalls,
    latencyMs,
    estimatedTokens: totalEstimatedTokens,
    estimatedCostUsd,
    latestCart,
    preview,
    order,
  };
}
