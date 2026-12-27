import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Plus,
  Send,
  MessageSquare,
  Trash2,
  Sparkles,
  Loader2,
  Flame,
  ShieldCheck,
  X,
  PanelLeftOpen,
  ExternalLink,
} from 'lucide-react';
import { Navbar } from '../components/Navbar';
import { CartPanel } from '../components/CartPanel';
import { ConfirmationModal } from '../components/ConfirmationModal';
import { ToolTrace } from '../components/ToolTrace';
import { MarkdownText } from '../components/MarkdownText';
import { Skeleton } from '../components/Skeleton';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { useToast } from '../context/ToastContext';
import { api, streamChatMessage } from '../lib/api';
import type { ChatMessage, ConversationSummary, OrderPreview, OrderView, ToolCallRecord } from '../types';

const QUICK_PROMPTS = [
  'Order something spicy under ₹300 that arrives within 30 minutes',
  'Show me vegetarian South Indian dishes',
  'Find desserts under ₹200',
  'View my cart',
];

export function ChatPage() {
  const { user } = useAuth();
  const { setCart, preview, setPreview, requestPreview, refreshCart } = useCart();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | undefined>();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingConvs, setLoadingConvs] = useState(true);
  const [loadingMsgs, setLoadingMsgs] = useState(false);

  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [statusLabel, setStatusLabel] = useState('');
  const [agentMode, setAgentMode] = useState<{ mode: string; model: string } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [confirmSubmitting, setConfirmSubmitting] = useState(false);

  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  const endRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, sending]);

  const loadConversations = useCallback(async () => {
    setLoadingConvs(true);
    try {
      const [convRes, modeRes] = await Promise.all([api.listConversations(), api.getAgentMode()]);
      setConversations(convRes.conversations);
      setAgentMode(modeRes);
    } catch {
      // ignore
    } finally {
      setLoadingConvs(false);
    }
  }, []);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations]);

  const selectConversation = async (id: string) => {
    setActiveConvId(id);
    setMobileSidebarOpen(false);
    setLoadingMsgs(true);
    try {
      const res = await api.getConversation(id);
      setMessages(res.conversation.messages);
    } catch {
      showToast('Failed to load conversation', 'error');
    } finally {
      setLoadingMsgs(false);
    }
  };

  const startNewConversation = () => {
    setActiveConvId(undefined);
    setMessages([]);
    setMobileSidebarOpen(false);
  };

  const deleteConv = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await api.deleteConversation(id);
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (activeConvId === id) {
        setActiveConvId(undefined);
        setMessages([]);
      }
      showToast('Conversation deleted', 'info');
    } catch {
      showToast('Could not delete conversation', 'error');
    }
  };

  const sendMessage = async (
    text: string,
    explicitConfirmation?: {
      confirmationId: string;
      highValueApproved?: boolean;
      budgetOverrideApproved?: boolean;
    },
  ) => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;

    setInput('');
    setSending(true);
    setStatusLabel('Connecting to Genie…');

    const userMsg: ChatMessage = {
      id: `local-u-${Date.now()}`,
      role: 'user',
      content: trimmed,
    };
    const assistantId = `local-a-${Date.now()}`;
    const placeholderAssistant: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      toolCallsJson: [],
    };

    setMessages((prev) => [...prev, userMsg, placeholderAssistant]);

    const liveTools: ToolCallRecord[] = [];
    let streamedText = '';
    let latestPreview: OrderPreview | undefined;
    let latestOrder: OrderView | undefined;
    let newConvId = activeConvId;

    try {
      await streamChatMessage(
        {
          conversationId: activeConvId,
          message: trimmed,
          explicitConfirmation,
        },
        {
          onEvent: (event, data) => {
            if (event === 'conversation') {
              const d = data as { conversationId: string; title: string };
              newConvId = d.conversationId;
              setActiveConvId(d.conversationId);
              setConversations((prev) => {
                if (prev.some((c) => c.id === d.conversationId)) return prev;
                return [
                  {
                    id: d.conversationId,
                    title: d.title,
                    createdAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString(),
                  },
                  ...prev,
                ];
              });
            } else if (event === 'status') {
              const d = data as { status: string };
              setStatusLabel(d.status);
            } else if (event === 'tool_result') {
              liveTools.push(data as ToolCallRecord);
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId ? { ...m, toolCallsJson: [...liveTools] } : m,
                ),
              );
            } else if (event === 'token') {
              const d = data as { text: string };
              streamedText += d.text;
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantId ? { ...m, content: streamedText } : m)),
              );
            } else if (event === 'cart') {
              setCart(data as Parameters<typeof setCart>[0]);
            } else if (event === 'preview') {
              latestPreview = data as OrderPreview;
              setPreview(latestPreview);
            } else if (event === 'order') {
              latestOrder = data as OrderView;
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantId ? { ...m, orderJson: latestOrder } : m)),
              );
            } else if (event === 'error') {
              const d = data as { message: string };
              showToast(d.message, 'error');
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId ? { ...m, content: `Error: ${d.message}` } : m,
                ),
              );
            }
          },
        },
      );

      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                content: streamedText || m.content,
                toolCallsJson: liveTools,
                previewJson: latestPreview,
                orderJson: latestOrder,
              }
            : m,
        ),
      );

      if (newConvId && !activeConvId) {
        void loadConversations();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Streaming failed';
      showToast(msg, 'error');
      setMessages((prev) =>
        prev.map((m) => (m.id === assistantId ? { ...m, content: `Sorry, something went wrong: ${msg}` } : m)),
      );
    } finally {
      setSending(false);
      setStatusLabel('');
    }
  };

  const handlePreviewFromCart = async () => {
    setPreviewLoading(true);
    try {
      await requestPreview();
      setMobileCartOpen(false);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleConfirmOrder = async (opts: {
    highValueApproved: boolean;
    budgetOverrideApproved: boolean;
  }) => {
    if (!preview) return;
    setConfirmSubmitting(true);
    try {
      const currentPreview = preview;
      setPreview(null);
      await sendMessage(
        opts.highValueApproved
          ? 'Approve high value order and place it'
          : 'Yes, confirm and place the order',
        {
          confirmationId: currentPreview.confirmationId,
          highValueApproved: opts.highValueApproved,
          budgetOverrideApproved: opts.budgetOverrideApproved,
        },
      );
      await refreshCart();
      showToast('Order placed successfully!', 'success');
    } finally {
      setConfirmSubmitting(false);
    }
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-neutral-50 border-r border-neutral-200">
      <div className="p-3 border-b border-neutral-200">
        <button
          onClick={startNewConversation}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-neutral-900 px-3 py-2.5 text-xs font-bold text-white hover:bg-neutral-800 transition-colors cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          New Chat
        </button>
      </div>
      <div className="flex-1 overflow-y-auto scrollbar-thin p-2 space-y-1">
        {loadingConvs ? (
          <div className="space-y-2 p-2">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        ) : conversations.length === 0 ? (
          <div className="px-3 py-8 text-center text-xs text-neutral-400">
            No conversations yet. Ask Genie anything!
          </div>
        ) : (
          conversations.map((c) => (
            <button
              key={c.id}
              onClick={() => void selectConversation(c.id)}
              className={`group flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left text-xs transition-colors cursor-pointer ${
                activeConvId === c.id
                  ? 'bg-orange-50 text-orange-700 font-semibold border border-orange-200'
                  : 'text-neutral-700 hover:bg-neutral-200/60 border border-transparent'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <MessageSquare className="h-3.5 w-3.5 shrink-0 opacity-70" />
                <span className="truncate">{c.title}</span>
              </div>
              <span
                onClick={(e) => void deleteConv(c.id, e)}
                className="opacity-0 group-hover:opacity-100 text-neutral-400 hover:text-red-500 p-0.5"
                title="Delete"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </span>
            </button>
          ))
        )}
      </div>

      {agentMode && (
        <div className="border-t border-neutral-200 p-3 text-[11px] text-neutral-500 space-y-1">
          <div className="flex items-center gap-1.5 font-semibold text-neutral-700">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
            MCP Active (8 tools)
          </div>
          <p className="truncate">
            Engine:{' '}
            <span className="font-mono text-neutral-700">
              {agentMode.mode === 'gemini' ? agentMode.model : 'fallback-planner'}
            </span>
          </p>
        </div>
      )}
    </div>
  );

  return (
    <div className="flex h-screen flex-col bg-white overflow-hidden">
      <Navbar onToggleMobileCart={() => setMobileCartOpen(true)} />

      <div className="flex flex-1 overflow-hidden relative">
        {/* Left Sidebar - Desktop */}
        <aside className="hidden lg:block w-64 shrink-0 h-full">{sidebarContent}</aside>

        {/* Left Sidebar - Mobile Drawer */}
        {mobileSidebarOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <div className="fixed inset-0 bg-neutral-950/50" onClick={() => setMobileSidebarOpen(false)} />
            <div className="relative w-72 max-w-[80vw] h-full shadow-2xl">{sidebarContent}</div>
          </div>
        )}

        {/* Main Chat Area */}
        <main className="flex flex-1 flex-col min-w-0 h-full bg-white">
          <div className="flex items-center justify-between border-b border-neutral-100 px-4 py-2.5">
            <div className="flex items-center gap-2">
              <button
                onClick={() => setMobileSidebarOpen(true)}
                className="lg:hidden rounded-lg border border-neutral-200 p-1.5 text-neutral-600"
                aria-label="Open conversations"
              >
                <PanelLeftOpen className="h-4 w-4" />
              </button>
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-orange-500 text-white">
                  <Sparkles className="h-3.5 w-3.5" />
                </span>
                <span className="text-sm font-bold text-neutral-900">Genie AI</span>
              </div>
              {agentMode?.mode === 'deterministic-fallback' && (
                <span className="hidden sm:inline-flex rounded-full bg-neutral-100 px-2 py-0.5 text-[10px] font-medium text-neutral-500 border border-neutral-200">
                  Deterministic MCP Planner (no GEMINI_API_KEY)
                </span>
              )}
            </div>
            {user && (
              <span className="text-[11px] font-medium text-neutral-500">
                {user.diet.toUpperCase()} · {user.city}
                {user.allergens.length > 0 ? ` · No ${user.allergens.join(', ')}` : ''}
              </span>
            )}
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto scrollbar-thin px-4 py-6 sm:px-6">
            <div className="mx-auto max-w-3xl space-y-5">
              {loadingMsgs ? (
                <div className="space-y-4">
                  <Skeleton className="h-12 w-2/3 ml-auto" />
                  <Skeleton className="h-28 w-4/5" />
                </div>
              ) : messages.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-10 text-center space-y-5">
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-orange-500 text-white shadow-lg shadow-orange-200">
                    <Flame className="h-7 w-7" />
                  </div>
                  <div className="max-w-md">
                    <h2 className="text-xl font-extrabold text-neutral-900">
                      What are you craving today{user ? `, ${user.name.split(' ')[0]}` : ''}?
                    </h2>
                    <p className="mt-1.5 text-sm text-neutral-500">
                      Genie calls Twiggy’s MCP tools in real time, checks your dietary and allergen rules, and asks before placing any order.
                    </p>
                  </div>
                  <div className="grid w-full max-w-xl gap-2 sm:grid-cols-2">
                    {QUICK_PROMPTS.map((q) => (
                      <button
                        key={q}
                        onClick={() => void sendMessage(q)}
                        className="rounded-xl border border-neutral-200 bg-neutral-50/70 px-3.5 py-2.5 text-left text-xs font-medium text-neutral-700 hover:border-orange-300 hover:bg-orange-50 hover:text-orange-800 transition-colors cursor-pointer"
                      >
                        “{q}”
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    {msg.role === 'user' ? (
                      <div className="max-w-[82%] rounded-2xl rounded-tr-sm bg-neutral-900 px-4 py-2.5 text-sm text-white shadow-xs">
                        {msg.content}
                      </div>
                    ) : (
                      <div className="w-full max-w-[92%] space-y-1.5">
                        <div className="rounded-2xl rounded-tl-sm border border-neutral-200 bg-white px-4 py-3 shadow-xs">
                          {msg.content ? (
                            <MarkdownText content={msg.content} />
                          ) : (
                            <div className="flex items-center gap-2 text-xs text-neutral-500">
                              <Loader2 className="h-3.5 w-3.5 animate-spin text-orange-500" />
                              <span>{statusLabel || 'Thinking…'}</span>
                            </div>
                          )}

                          {msg.orderJson && msg.orderJson.id && (
                            <button
                              onClick={() => navigate(`/orders/${msg.orderJson!.id}`)}
                              className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-orange-50 border border-orange-200 px-3 py-1.5 text-xs font-bold text-orange-700 hover:bg-orange-100 cursor-pointer"
                            >
                              Track Order {msg.orderJson.id}
                              <ExternalLink className="h-3.5 w-3.5" />
                            </button>
                          )}

                          {msg.previewJson && (
                            <button
                              onClick={() => setPreview(msg.previewJson!)}
                              className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                            >
                              Open Confirmation Modal (₹{msg.previewJson.cart.totalAmount})
                            </button>
                          )}
                        </div>

                        {msg.toolCallsJson && msg.toolCallsJson.length > 0 && (
                          <ToolTrace toolCalls={msg.toolCallsJson} />
                        )}
                      </div>
                    )}
                  </div>
                ))
              )}
              <div ref={endRef} />
            </div>
          </div>

          {/* Input Bar */}
          <div className="border-t border-neutral-200 bg-white p-3 sm:p-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendMessage(input);
              }}
              className="mx-auto flex max-w-3xl items-center gap-2"
            >
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                disabled={sending}
                placeholder='Ask Genie… e.g. "Find spicy veg food under ₹300"'
                className="flex-1 rounded-xl border border-neutral-300 bg-neutral-50 px-4 py-3 text-sm outline-none focus:border-orange-500 focus:bg-white focus:ring-2 focus:ring-orange-100 disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={sending || !input.trim()}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-orange-500 text-white shadow-sm hover:bg-orange-600 disabled:opacity-50 transition-colors cursor-pointer"
                aria-label="Send message"
              >
                {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              </button>
            </form>
          </div>
        </main>

        {/* Right Live Cart Panel - Desktop */}
        <aside className="hidden md:block w-80 shrink-0 border-l border-neutral-200 h-full">
          <CartPanel onPreviewOrder={() => void handlePreviewFromCart()} previewLoading={previewLoading} />
        </aside>

        {/* Right Live Cart Panel - Mobile Drawer */}
        {mobileCartOpen && (
          <div className="fixed inset-0 z-50 flex justify-end md:hidden">
            <div className="fixed inset-0 bg-neutral-950/50" onClick={() => setMobileCartOpen(false)} />
            <div className="relative w-80 max-w-[90vw] h-full bg-white shadow-2xl">
              <button
                onClick={() => setMobileCartOpen(false)}
                className="absolute right-3 top-3 z-10 rounded-lg p-1 text-neutral-500 hover:bg-neutral-100"
              >
                <X className="h-4 w-4" />
              </button>
              <CartPanel onPreviewOrder={() => void handlePreviewFromCart()} previewLoading={previewLoading} />
            </div>
          </div>
        )}
      </div>

      {/* Explicit Confirmation Modal */}
      {preview && (
        <ConfirmationModal
          preview={preview}
          submitting={confirmSubmitting}
          onCancel={() => setPreview(null)}
          onConfirm={(opts) => void handleConfirmOrder(opts)}
        />
      )}
    </div>
  );
}
