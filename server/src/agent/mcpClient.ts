import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { config } from '../config.js';

export interface McpToolCallRecord {
  tool: string;
  args: Record<string, unknown>;
  durationMs: number;
  isError: boolean;
  result: unknown;
}

export interface McpClientSession {
  listTools: () => Promise<Array<{ name: string; description?: string; inputSchema: unknown }>>;
  callTool: (name: string, args: Record<string, unknown>) => Promise<McpToolCallRecord>;
  close: () => Promise<void>;
}

/**
 * Connects Genie to the live Twiggy Streamable HTTP MCP server (`/mcp`)
 * authenticated with the user's Bearer JWT token.
 */
export async function connectUserMcpClient(
  bearerToken: string,
  mcpUrl: string = config.MCP_SERVER_URL,
): Promise<McpClientSession> {
  const transport = new StreamableHTTPClientTransport(new URL(mcpUrl), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${bearerToken}`,
      },
    },
  });

  const client = new Client(
    {
      name: 'twiggy-genie-agent',
      version: '1.0.0',
    },
    {
      capabilities: {},
    },
  );

  await client.connect(transport);

  return {
    async listTools() {
      const res = await client.listTools();
      return res.tools.map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema,
      }));
    },

    async callTool(name: string, args: Record<string, unknown>): Promise<McpToolCallRecord> {
      const started = Date.now();
      const response = await client.callTool({
        name,
        arguments: args,
      });
      const durationMs = Date.now() - started;

      let parsed: unknown = response.structuredContent ?? null;
      if (parsed === null && Array.isArray(response.content)) {
        const textBlock = response.content.find(
          (c): c is { type: 'text'; text: string } => c.type === 'text',
        );
        if (textBlock) {
          try {
            parsed = JSON.parse(textBlock.text);
          } catch {
            parsed = textBlock.text;
          }
        }
      }

      return {
        tool: name,
        args,
        durationMs,
        isError: Boolean(response.isError),
        result: parsed,
      };
    },

    async close() {
      await client.close().catch(() => {});
    },
  };
}
