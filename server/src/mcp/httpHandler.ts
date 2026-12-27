import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Request, Response } from 'express';
import { extractBearerToken } from '../middleware/auth.js';
import { getUserFromToken } from '../services/authService.js';
import { createTwiggyMcpServer } from './server.js';

/**
 * Stateless per-request Streamable HTTP MCP handler mounted at `/mcp`.
 * Each request MUST carry a valid user JWT Bearer token. A fresh user-scoped
 * McpServer + StreamableHTTPServerTransport handles the call so two users can
 * never share session state or leak cart/order context.
 */
export async function handleMcpRequest(req: Request, res: Response): Promise<void> {
  const token = extractBearerToken(req.headers.authorization);
  if (!token) {
    res.status(401).json({
      jsonrpc: '2.0',
      error: {
        code: -32001,
        message: 'Unauthorized: missing or invalid Authorization Bearer token.',
      },
      id: null,
    });
    return;
  }

  let user;
  try {
    user = await getUserFromToken(token);
  } catch {
    res.status(401).json({
      jsonrpc: '2.0',
      error: {
        code: -32001,
        message: 'Unauthorized: invalid or expired Bearer token.',
      },
      id: null,
    });
    return;
  }

  // Stateless mode supports pure POST JSON-RPC calls cleanly for Inspector, curl, SDK clients, and horizontal scaling.
  if (req.method === 'GET' || req.method === 'DELETE') {
    res.status(405).json({
      jsonrpc: '2.0',
      error: {
        code: -32000,
        message: 'Method not allowed in stateless Streamable HTTP mode. Use POST /mcp.',
      },
      id: null,
    });
    return;
  }

  const server = createTwiggyMcpServer(user);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  res.on('close', () => {
    void transport.close().catch(() => {});
    void server.close().catch(() => {});
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error('[MCP] Request handling error:', err);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: {
          code: -32603,
          message: 'Internal MCP server error.',
        },
        id: null,
      });
    }
  }
}
