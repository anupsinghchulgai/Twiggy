import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { config } from './config.js';
import { prisma } from './db.js';
import { handleMcpRequest } from './mcp/httpHandler.js';
import { errorHandler } from './middleware/error.js';
import { authRouter } from './routes/auth.js';
import { chatRouter } from './routes/chat.js';
import { commerceRouter } from './routes/commerce.js';
import { startOrderSimulator, stopOrderSimulator } from './services/orderSimulator.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function createApp() {
  const app = express();

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  const allowedOrigins = config.CORS_ORIGIN.split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(null, true);
      },
      credentials: true,
      exposedHeaders: ['mcp-session-id'],
    }),
  );

  app.use(express.json({ limit: '1mb' }));

  app.get('/health', async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({
        status: 'ok',
        service: 'twiggy-platform',
        database: 'connected',
        agentMode: config.hasGemini ? 'gemini' : 'deterministic-fallback',
        mcpEndpoint: '/mcp',
        timestamp: new Date().toISOString(),
      });
    } catch {
      res.status(503).json({
        status: 'error',
        database: 'disconnected',
      });
    }
  });

  // Streamable HTTP MCP Server (Bearer token per user, stateless)
  app.all('/mcp', (req, res) => {
    void handleMcpRequest(req, res);
  });

  // REST API routes
  app.use('/api', authRouter);
  app.use('/api', commerceRouter);
  app.use('/api', chatRouter);

  // Serve built React SPA when present (supports both tsx src/index.ts and compiled dist/src/index.js)
  const webDistCandidates = [
    path.resolve(__dirname, '../../web/dist'),
    path.resolve(__dirname, '../../../web/dist'),
  ];
  const webDist = webDistCandidates.find((p) => fs.existsSync(p));
  if (webDist) {
    app.use(express.static(webDist));
    app.get(/^(?!\/api|\/mcp|\/health).*/, (_req, res) => {
      res.sendFile(path.join(webDist, 'index.html'));
    });
  }

  app.use(errorHandler);
  return app;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMain) {
  const app = createApp();
  const server = app.listen(config.PORT, () => {
    console.log(`[Twiggy] Server running on http://localhost:${config.PORT}`);
    console.log(`[Twiggy] MCP Streamable HTTP endpoint: http://localhost:${config.PORT}/mcp`);
    console.log(
      `[Twiggy] Genie Agent mode: ${config.hasGemini ? `Gemini (${config.GEMINI_MODEL})` : 'deterministic-fallback (set GEMINI_API_KEY for live Gemini)'}`,
    );
    startOrderSimulator();
  });

  const shutdown = async () => {
    stopOrderSimulator();
    server.close();
    await prisma.$disconnect().catch(() => {});
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
