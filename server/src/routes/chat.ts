import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { AppError } from '../middleware/error.js';
import { runGenieTurn } from '../agent/genieAgent.js';

export const chatRouter = Router();

chatRouter.use(requireAuth);

chatRouter.get('/chat/mode', (_req, res) => {
  res.json({
    mode: config.hasGemini ? 'gemini' : 'deterministic-fallback',
    model: config.hasGemini ? config.GEMINI_MODEL : 'twiggy-mcp-planner-v1',
    mcpServerUrl: config.MCP_SERVER_URL,
  });
});

chatRouter.get('/conversations', async (req: AuthenticatedRequest, res, next) => {
  try {
    const conversations = await prisma.conversation.findMany({
      where: { userId: req.user!.id },
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        title: true,
        createdAt: true,
        updatedAt: true,
        _count: { select: { messages: true } },
      },
    });
    res.json({ conversations });
  } catch (err) {
    next(err);
  }
});

chatRouter.post('/conversations', async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = z.object({ title: z.string().trim().min(1).max(80).optional() }).parse(req.body ?? {});
    const conversation = await prisma.conversation.create({
      data: {
        userId: req.user!.id,
        title: body.title ?? 'New Food Order',
      },
    });
    res.status(201).json({ conversation });
  } catch (err) {
    next(err);
  }
});

chatRouter.get('/conversations/:id', async (req: AuthenticatedRequest, res, next) => {
  try {
    const conversation = await prisma.conversation.findUnique({
      where: { id: String(req.params.id) },
      include: { messages: { orderBy: { createdAt: 'asc' } } },
    });
    if (!conversation) {
      throw new AppError('NOT_FOUND', 'Conversation not found.', 404);
    }
    if (conversation.userId !== req.user!.id) {
      throw new AppError('FORBIDDEN', 'You do not have access to this conversation.', 403);
    }
    res.json({ conversation });
  } catch (err) {
    next(err);
  }
});

chatRouter.delete('/conversations/:id', async (req: AuthenticatedRequest, res, next) => {
  try {
    const conversation = await prisma.conversation.findUnique({
      where: { id: String(req.params.id) },
    });
    if (!conversation) {
      throw new AppError('NOT_FOUND', 'Conversation not found.', 404);
    }
    if (conversation.userId !== req.user!.id) {
      throw new AppError('FORBIDDEN', 'You do not have access to this conversation.', 403);
    }
    await prisma.conversation.delete({ where: { id: conversation.id } });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

const ChatStreamSchema = z.object({
  conversationId: z.string().trim().optional(),
  message: z.string().trim().min(1).max(2000),
  /** Optional explicit client UI flag set ONLY when the user clicks "Confirm & Place Order" or "Approve High-Value Order" */
  explicitConfirmation: z
    .object({
      confirmationId: z.string().trim().min(10),
      highValueApproved: z.boolean().optional(),
      budgetOverrideApproved: z.boolean().optional(),
    })
    .optional(),
});

/**
 * Server-Sent Events (SSE) endpoint for streaming Genie responses, tool-call trace,
 * live cart updates, order previews, and confirmed orders.
 */
chatRouter.post('/chat/stream', async (req: AuthenticatedRequest, res, next) => {
  let parsed;
  try {
    parsed = ChatStreamSchema.parse(req.body);
  } catch (err) {
    next(err);
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const sendEvent = (event: string, data: unknown) => {
    if (res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    await runGenieTurn({
      user: req.user!,
      bearerToken: req.bearerToken!,
      conversationId: parsed.conversationId,
      userMessage: parsed.message,
      explicitConfirmation: parsed.explicitConfirmation,
      emit: sendEvent,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unexpected agent error';
    sendEvent('error', { message: msg });
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
});
