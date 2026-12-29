import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import type { User } from "../shared/types";
import {
  AssistantError,
  assistantClient,
  isAssistantSuspended,
  streamChat,
} from "./client";
import type {
  ChatError,
  ChatMessage,
  ChatStep,
  OrderDraftGift,
  OrderDraftPayload,
  OrderDraftSeed,
  PageBridgeControls,
  Proposal,
  ServerMessage,
  SessionSummary,
  UsageInfo,
} from "./types";

const PAGE_LABELS: Record<string, string> = {
  "/": "Thành tích thi đua",
  "/orders": "Đơn cấp hàng",
  "/inventory": "Kho & sản phẩm",
  "/members": "Đội ngũ",
  "/finance": "Thu chi",
  "/tasks": "Công việc",
  "/logs": "Nhật ký",
  "/settings": "Cấu hình",
};

type PageRegistration = {
  id?: string;
  page?: string;
  path?: string;
  tab?: string;
  search?: string;
  visibleCount?: number;
  controls?: PageBridgeControls;
};

type PendingUi = {
  action: string;
  payload: Record<string, unknown>;
};

function uiTargetPath(action: string): string | null {
  if (
    action === "orders_tab" ||
    action === "orders_search" ||
    action === "open_order_form"
  ) {
    return "/orders";
  }
  if (action === "inventory_tab" || action === "inventory_search") {
    return "/inventory";
  }
  return null;
}

export type AssistantActions = {
  openAssistant: () => void;
  closeAssistant: () => void;
  toggleAssistant: () => void;
  sendMessage: (text: string) => Promise<void>;
  stopStreaming: () => void;
  newChat: () => void;
  loadSessions: () => Promise<void>;
  refreshShell: () => Promise<void>;
  selectSession: (id: string) => Promise<void>;
  deleteSession: (id: string) => Promise<void>;
  refreshUsage: () => Promise<void>;
  confirmProposal: (proposalId: string) => Promise<unknown>;
  rejectProposal: (proposalId: string) => Promise<void>;
  consumeProposal: (proposalId: string) => Promise<void>;
  retryLast: () => void;
  registerPage: (registration: PageRegistration) => () => void;
  openOrderDraft: (proposal: Proposal) => void;
};

export type AssistantState = {
  open: boolean;
  sessions: SessionSummary[];
  activeSessionId: string | null;
  messages: ChatMessage[];
  usage: UsageInfo | null;
  onlineUsers: number | null;
  sending: boolean;
  historyLoading: boolean;
  serviceError: string | null;
  retryText: string | null;
  path: string;
  user: User;
};

const ActionsContext = createContext<AssistantActions | null>(null);
const StateContext = createContext<AssistantState | null>(null);

function uid(prefix: string): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof AssistantError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

const sleep = (ms: number) =>
  new Promise<void>((resolve) => window.setTimeout(resolve, ms));

const RECOVERY_WINDOW_MS = 90_000;

function recoveredAnswer(
  items: ServerMessage[],
  knownIds: Set<string>,
): ServerMessage | null {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index];
    if (item.role === "assistant" && !knownIds.has(item.id)) return item;
  }
  return null;
}

function seedGiftsFromPayload(
  payload: Partial<OrderDraftPayload>,
): OrderDraftGift[] {
  if (!Array.isArray(payload.gifts)) return [];
  return payload.gifts
    .filter(
      (gift) =>
        !!gift &&
        Number.isFinite(Number(gift.quantity)) &&
        Number(gift.quantity) > 0 &&
        (!!gift.giftItemId || !!gift.giftName?.trim()),
    )
    .map((gift) => ({
      giftItemId: gift.giftItemId || null,
      giftName: gift.giftName,
      quantity: Number(gift.quantity),
    }));
}

function draftSeedFromProposal(proposal: Proposal): OrderDraftSeed | null {
  const payload = proposal.payload as Partial<OrderDraftPayload>;
  if (!payload.orderWeekId || !Array.isArray(payload.items)) return null;
  return {
    proposalId: proposal.proposalId,
    orderWeekId: payload.orderWeekId,
    items: payload.items.map((item) => ({
      productId: item.productId,
      quantity: item.quantity,
    })),
    gifts: seedGiftsFromPayload(payload),
  };
}

export function AssistantProvider({
  user,
  children,
}: {
  user: User;
  children: ReactNode;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [usage, setUsage] = useState<UsageInfo | null>(null);
  const [onlineUsers, setOnlineUsers] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [serviceError, setServiceError] = useState<string | null>(null);
  const [retryText, setRetryText] = useState<string | null>(null);

  const activeSessionRef = useRef<string | null>(null);
  const sendingRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const pageRef = useRef<PageRegistration>({
    page: PAGE_LABELS[location.pathname] || "Ứng dụng XTN",
  });
  const pendingUiRef = useRef<PendingUi[]>([]);
  const lastUserTextRef = useRef("");
  const knownMessageIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    knownMessageIdsRef.current = new Set(messages.map((item) => item.id));
  }, [messages]);

  const setActive = useCallback((id: string | null) => {
    activeSessionRef.current = id;
    setActiveSessionId(id);
  }, []);

  const refreshUsage = useCallback(async () => {
    try {
      const data = await assistantClient.getUsage();
      setUsage(data);
      setServiceError(null);
    } catch (error) {
      if (error instanceof AssistantError && error.status === 401) return;
      if (error instanceof AssistantError && error.status === 0) {
        setServiceError(error.message);
      }
    }
  }, []);

  const loadSessions = useCallback(async () => {
    try {
      const data = await assistantClient.listSessions();
      setSessions(data.items);
    } catch (error) {
      if (error instanceof AssistantError && error.status === 0) {
        setServiceError(error.message);
      }
    }
  }, []);

  const refreshShell = useCallback(async () => {
    try {
      const data = await assistantClient.bootstrap();
      setUsage(data.usage);
      setSessions(data.sessions);
      setServiceError(null);
    } catch (error) {
      if (error instanceof AssistantError && error.status === 401) return;
      if (error instanceof AssistantError && error.status === 0) {
        setServiceError(error.message);
      }
    }
  }, []);

  const refreshPresence = useCallback(async () => {
    try {
      const data = await assistantClient.presence();
      setOnlineUsers(data.onlineUsers);
    } catch {
      /* Presence is best-effort and must never block chat. */
    }
  }, []);

  useEffect(() => {
    // Lazy-connect only when the user opens the assistant so an offline laptop
    // running the assistant never causes network traffic or errors on app load.
    if (!open || isAssistantSuspended()) return;
    void refreshShell();
    void refreshPresence();
    const timer = window.setInterval(() => {
      void refreshPresence();
    }, 10000);
    return () => window.clearInterval(timer);
  }, [open, refreshShell, refreshPresence]);

  useEffect(() => {
    pageRef.current = {
      ...pageRef.current,
      page: PAGE_LABELS[location.pathname] || "Ứng dụng XTN",
      path: location.pathname,
    };
    if (pendingUiRef.current.length) {
      pendingUiRef.current = pendingUiRef.current.filter(
        (item) => uiTargetPath(item.action) === location.pathname,
      );
    }
  }, [location.pathname]);

  const updateProposal = useCallback(
    (proposalId: string, updater: (proposal: Proposal) => Proposal) => {
      setMessages((prev) =>
        prev.map((message) => {
          if (!message.proposals?.some((p) => p.proposalId === proposalId)) {
            return message;
          }
          return {
            ...message,
            proposals: message.proposals.map((proposal) =>
              proposal.proposalId === proposalId
                ? updater(proposal)
                : proposal,
            ),
          };
        }),
      );
    },
    [],
  );

  const runPageUi = useCallback(
    (action: string, payload: Record<string, unknown>): boolean => {
      const controls = pageRef.current.controls;
      if (!controls) return false;
      if (action === "orders_tab" || action === "inventory_tab") {
        const tab = String(payload.tab || "");
        if (!tab || !controls.setTab) return false;
        controls.setTab(tab);
        return true;
      }
      if (action === "orders_search" || action === "inventory_search") {
        if (!controls.setSearch) return false;
        controls.setSearch(String(payload.query || ""));
        return true;
      }
      if (action === "open_order_form") {
        if (!controls.openDraft) return false;
        const proposal = payload.proposal as Proposal | undefined;
        if (proposal) {
          const seed = draftSeedFromProposal(proposal);
          if (!seed) return false;
          controls.openDraft(seed);
          return true;
        }
        const orderWeekId = String(payload.orderWeekId || "");
        const items = payload.items;
        if (!orderWeekId || !Array.isArray(items)) return false;
        controls.openDraft({
          proposalId: payload.proposalId
            ? String(payload.proposalId)
            : undefined,
          orderWeekId,
          items: items as { productId: string; quantity: number }[],
          gifts: seedGiftsFromPayload(payload as Partial<OrderDraftPayload>),
        });
        return true;
      }
      return false;
    },
    [],
  );

  const flushPending = useCallback(() => {
    if (!pageRef.current.controls || !pendingUiRef.current.length) return;
    const current = window.location.pathname;
    const runnable = pendingUiRef.current.filter(
      (item) => uiTargetPath(item.action) === current,
    );
    if (!runnable.length) return;
    pendingUiRef.current = pendingUiRef.current.filter(
      (item) => !runnable.includes(item),
    );
    for (const item of runnable) {
      runPageUi(item.action, item.payload);
    }
  }, [runPageUi]);

  const dispatchUi = useCallback(
    (action: string, payload: Record<string, unknown>) => {
      if (action === "navigate") {
        const path = String(payload.path || "/");
        if (path.startsWith("/")) navigate(path);
        return;
      }
      const target = uiTargetPath(action);
      if (!target) return;
      if (window.location.pathname === target && runPageUi(action, payload)) {
        return;
      }
      pendingUiRef.current.push({ action, payload });
      if (window.location.pathname !== target) navigate(target);
      else flushPending();
    },
    [flushPending, navigate, runPageUi],
  );

  const registerPage = useCallback(
    (registration: PageRegistration) => {
      const id = registration.id || uid("page");
      pageRef.current = {
        ...pageRef.current,
        ...registration,
        id,
        page: PAGE_LABELS[window.location.pathname] || pageRef.current.page,
      };
      flushPending();
      return () => {
        if (pageRef.current.id !== id) return;
        pageRef.current = {
          ...pageRef.current,
          id: undefined,
          controls: undefined,
          tab: undefined,
          search: undefined,
          visibleCount: undefined,
        };
      };
    },
    [flushPending],
  );

  const stopStreaming = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const stopCurrent = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    sendingRef.current = false;
    setSending(false);
  }, []);

  const newChat = useCallback(() => {
    stopCurrent();
    setActive(null);
    setMessages([]);
    setRetryText(null);
    setServiceError(null);
  }, [setActive, stopCurrent]);

  const loadMessages = useCallback(
    async (sessionId: string) => {
      stopCurrent();
      setActive(sessionId);
      setMessages([]);
      setRetryText(null);
      setHistoryLoading(true);
      try {
        const data = await assistantClient.getMessages(sessionId);
        if (activeSessionRef.current !== sessionId) return;
        setMessages(
          data.items.map((item) => ({
            id: item.id,
            role: item.role,
            content: item.content,
            createdAt: item.createdAt,
            proposals: item.proposals || [],
          })),
        );
      } catch (error) {
        if (activeSessionRef.current === sessionId) {
          if (error instanceof AssistantError && error.status === 0) {
            setServiceError(error.message);
          }
          setMessages([
            {
              id: uid("history-error"),
              role: "assistant",
              content: "",
              error: {
                code: error instanceof AssistantError ? error.code : "ERROR",
                message: errorMessage(error, "Không tải được lịch sử hội thoại"),
              },
            },
          ]);
        }
      } finally {
        if (activeSessionRef.current === sessionId) setHistoryLoading(false);
      }
    },
    [setActive, stopCurrent],
  );

  const selectSession = useCallback(
    async (id: string) => {
      await loadMessages(id);
    },
    [loadMessages],
  );

  const deleteSession = useCallback(
    async (id: string) => {
      try {
        await assistantClient.deleteSession(id);
        setSessions((prev) => prev.filter((session) => session.id !== id));
        if (activeSessionRef.current === id) {
          stopCurrent();
          setActive(null);
          setMessages([]);
          setRetryText(null);
        }
      } catch (error) {
        setServiceError(errorMessage(error, "Không xóa được phiên chat"));
      }
    },
    [setActive, stopCurrent],
  );

  const sendMessage = useCallback(
    async (raw: string) => {
      if (isAssistantSuspended()) return;
      const text = raw.trim();
      if (!text || sendingRef.current) return;
      setServiceError(null);
      setRetryText(null);
      lastUserTextRef.current = text;

      let sessionId = activeSessionRef.current;
      const knownIds = new Set(knownMessageIdsRef.current);
      const userId = uid("user");
      const assistantId = uid("assistant");
      setMessages((prev) => [
        ...prev,
        { id: userId, role: "user", content: text },
        {
          id: assistantId,
          role: "assistant",
          content: "",
          steps: [],
          proposals: [],
          pending: true,
        },
      ]);
      sendingRef.current = true;
      setSending(true);
      const controller = new AbortController();
      abortRef.current = controller;
      const context: Record<string, unknown> = {
        path: pageRef.current.path || window.location.pathname,
        page: pageRef.current.page,
        ...(pageRef.current.tab ? { tab: pageRef.current.tab } : {}),
        ...(pageRef.current.search ? { search: pageRef.current.search } : {}),
        ...(typeof pageRef.current.visibleCount === "number"
          ? { visibleCount: pageRef.current.visibleCount }
          : {}),
      };

      // Batch streamed tokens (~20 fps) so the panel and Markdown renderer do not
      // re-render on every provider chunk while keeping the typewriter smooth.
      let tokenBuffer = "";
      let tokenTimer: number | null = null;
      const flushTokens = () => {
        if (tokenTimer !== null) {
          window.clearTimeout(tokenTimer);
          tokenTimer = null;
        }
        if (!tokenBuffer) return;
        const chunk = tokenBuffer;
        tokenBuffer = "";
        setMessages((prev) =>
          prev.map((message) =>
            message.id === assistantId
              ? { ...message, content: message.content + chunk }
              : message,
          ),
        );
      };
      const queueToken = (chunk: string) => {
        tokenBuffer += chunk;
        if (tokenTimer === null) {
          tokenTimer = window.setTimeout(flushTokens, 50);
        }
      };
      try {
        await streamChat(
          { sessionId: sessionId || undefined, message: text, context },
          (event) => {
            if (event.type === "meta") {
              if (!sessionId && event.sessionId) {
                sessionId = event.sessionId;
                setActive(sessionId);
                const now = new Date().toISOString();
                const created: SessionSummary = {
                  id: sessionId,
                  title: text.slice(0, 60),
                  createdAt: now,
                  updatedAt: now,
                };
                setSessions((prev) => [
                  created,
                  ...prev.filter((item) => item.id !== created.id),
                ]);
              }
            } else if (event.type === "token") {
              queueToken(event.text);
            } else if (event.type === "step") {
              flushTokens();
              setMessages((prev) =>
                prev.map((message) => {
                  if (message.id !== assistantId) return message;
                  const steps = message.steps || [];
                  const index = steps.findIndex((step) => step.id === event.id);
                  const incoming: ChatStep = {
                    id: event.id,
                    tool: event.tool,
                    operationId: event.operationId,
                    label: event.label,
                    status: event.status,
                    durationMs: event.durationMs,
                  };
                  const nextSteps =
                    index >= 0
                      ? steps.map((step, stepIndex) =>
                          stepIndex === index
                            ? {
                                ...step,
                                ...incoming,
                                durationMs:
                                  event.durationMs ?? step.durationMs,
                              }
                            : step,
                        )
                      : [...steps, incoming];
                  return { ...message, steps: nextSteps };
                }),
              );
            } else if (event.type === "proposal") {
              flushTokens();
              setMessages((prev) =>
                prev.map((message) => {
                  if (message.id !== assistantId) return message;
                  const proposals = message.proposals || [];
                  const index = proposals.findIndex(
                    (item) => item.proposalId === event.proposal.proposalId,
                  );
                  const next =
                    index >= 0
                      ? proposals.map((item, itemIndex) =>
                          itemIndex === index ? event.proposal : item,
                        )
                      : [...proposals, event.proposal];
                  return { ...message, proposals: next };
                }),
              );
            } else if (event.type === "ui") {
              flushTokens();
              dispatchUi(event.action, event.payload);
            } else if (event.type === "error") {
              flushTokens();
              const chatError: ChatError = {
                code: event.code,
                message: event.message,
                retryable: event.retryable,
              };
              setMessages((prev) =>
                prev.map((message) =>
                  message.id === assistantId
                    ? { ...message, pending: false, error: chatError }
                    : message,
                ),
              );
              if (event.retryable) setRetryText(lastUserTextRef.current);
            } else if (event.type === "done") {
              flushTokens();
              setMessages((prev) =>
                prev.map((message) =>
                  message.id === assistantId
                    ? {
                        ...message,
                        pending: false,
                        refused: event.finishReason === "refused",
                      }
                    : message,
                ),
              );
            }
          },
          controller.signal,
        );
      } catch (error) {
        flushTokens();
        const markStopped = () => {
          setMessages((prev) =>
            prev.map((message) =>
              message.id === assistantId
                ? {
                    ...message,
                    pending: false,
                    error: message.content
                      ? null
                      : {
                          code: "ABORTED",
                          message: "Đã dừng phản hồi.",
                          retryable: true,
                        },
                  }
                : message,
            ),
          );
        };
        if ((error as Error).name === "AbortError" || controller.signal.aborted) {
          markStopped();
        } else {
          const assistantError =
            error instanceof AssistantError
              ? error
              : new AssistantError(
                  0,
                  "ERROR",
                  errorMessage(error, "Không xử lý được phản hồi"),
                );
          const canRecover =
            !!sessionId &&
            (assistantError.code === "STREAM_INTERRUPTED" ||
              assistantError.status === 0);
          let recovered: ServerMessage | null = null;
          if (canRecover && sessionId) {
            // The server keeps generating and saves the answer even if the
            // Tailscale stream drops. Keep the bubble pending and recover it
            // silently for up to 90s instead of showing a network error early.
            setMessages((prev) =>
              prev.map((message) =>
                message.id === assistantId
                  ? { ...message, pending: true, error: null }
                  : message,
              ),
            );
            const deadline = Date.now() + RECOVERY_WINDOW_MS;
            while (Date.now() < deadline && !controller.signal.aborted) {
              try {
                const data = await assistantClient.getMessages(sessionId);
                const found = recoveredAnswer(data.items, knownIds);
                if (found) {
                  recovered = found;
                  break;
                }
              } catch {
                /* keep waiting for the saved answer */
              }
              if (Date.now() < deadline && !controller.signal.aborted) {
                await sleep(1500);
              }
            }
          }
          if (controller.signal.aborted) {
            markStopped();
          } else if (recovered) {
            setMessages((prev) =>
              prev.map((message) =>
                message.id === assistantId
                  ? {
                      ...message,
                      content: recovered.content,
                      proposals: recovered.proposals || [],
                      pending: false,
                      error: null,
                    }
                  : message,
              ),
            );
            setRetryText(null);
            setServiceError(null);
          } else {
            setMessages((prev) =>
              prev.map((message) =>
                message.id === assistantId
                  ? {
                      ...message,
                      pending: false,
                      error: {
                        code: assistantError.code,
                        message: canRecover
                          ? "Không kết nối được trợ lý sau nhiều lần thử. Vui lòng bấm Thử lại."
                          : assistantError.message,
                        retryable: true,
                      },
                    }
                  : message,
              ),
            );
            setRetryText(text);
            if (assistantError.status === 0) {
              setServiceError(assistantError.message);
            }
          }
        }
      } finally {
        flushTokens();
        setMessages((prev) =>
          prev.map((message) =>
            message.id === assistantId && message.pending
              ? { ...message, pending: false }
              : message,
          ),
        );
        if (abortRef.current === controller) abortRef.current = null;
        sendingRef.current = false;
        setSending(false);
        setSessions((prev) =>
          prev.map((session) =>
            session.id === sessionId && !session.title
              ? {
                  ...session,
                  title: text.slice(0, 60),
                  updatedAt: new Date().toISOString(),
                }
              : session,
          ),
        );
        void refreshUsage();
      }
    },
    [dispatchUi, refreshUsage, setActive],
  );

  const retryLast = useCallback(() => {
    if (!retryText || sendingRef.current) return;
    void sendMessage(retryText);
  }, [retryText, sendMessage]);

  const confirmProposal = useCallback(
    async (proposalId: string) => {
      updateProposal(proposalId, (proposal) => ({
        ...proposal,
        status: "CONFIRMING",
        error: null,
      }));
      try {
        const result = await assistantClient.confirmProposal(proposalId);
        updateProposal(proposalId, (proposal) => ({
          ...proposal,
          status: "CONFIRMED",
          result: result.result,
          error: null,
        }));
        await queryClient.invalidateQueries({
          predicate: (query) =>
            query.queryKey[0] !== "session" &&
            !String(query.queryKey[0]).startsWith("session"),
        });
        return result.result;
      } catch (error) {
        const assistantError =
          error instanceof AssistantError
            ? error
            : new AssistantError(0, "ERROR", errorMessage(error, "Không thực hiện được thao tác"));
        updateProposal(proposalId, (proposal) => ({
          ...proposal,
          status:
            assistantError.code === "PROPOSAL_EXPIRED" ? "EXPIRED" : "FAILED",
          error: { code: assistantError.code, message: assistantError.message },
        }));
        throw assistantError;
      }
    },
    [queryClient, updateProposal],
  );

  const rejectProposal = useCallback(
    async (proposalId: string) => {
      try {
        await assistantClient.rejectProposal(proposalId);
        updateProposal(proposalId, (proposal) => ({
          ...proposal,
          status: "REJECTED",
          error: null,
        }));
      } catch (error) {
        updateProposal(proposalId, (proposal) => ({
          ...proposal,
          error: {
            code: error instanceof AssistantError ? error.code : "ERROR",
            message: errorMessage(error, "Không bỏ qua được đề xuất"),
          },
        }));
      }
    },
    [updateProposal],
  );

  const consumeProposal = useCallback(
    async (proposalId: string) => {
      try {
        await assistantClient.consumeProposal(proposalId);
        updateProposal(proposalId, (proposal) => ({
          ...proposal,
          status: "CONSUMED",
        }));
      } catch {
        /* proposal will expire naturally if consume call fails */
      }
    },
    [updateProposal],
  );

  const openOrderDraft = useCallback(
    (proposal: Proposal) => {
      if (proposal.status && proposal.status !== "OPEN") return;
      dispatchUi("open_order_form", {
        proposalId: proposal.proposalId,
        proposal,
      });
    },
    [dispatchUi],
  );

  useEffect(
    () => () => {
      abortRef.current?.abort();
    },
    [],
  );

  const actions = useMemo<AssistantActions>(
    () => ({
      openAssistant: () => setOpen(true),
      closeAssistant: () => setOpen(false),
      toggleAssistant: () => setOpen((value) => !value),
      sendMessage,
      stopStreaming,
      newChat,
      loadSessions,
      refreshShell,
      selectSession,
      deleteSession,
      refreshUsage,
      confirmProposal,
      rejectProposal,
      consumeProposal,
      retryLast,
      registerPage,
      openOrderDraft,
    }),
    [
      confirmProposal,
      consumeProposal,
      deleteSession,
      loadSessions,
      newChat,
      openOrderDraft,
      refreshShell,
      refreshUsage,
      registerPage,
      rejectProposal,
      retryLast,
      selectSession,
      sendMessage,
      stopStreaming,
    ],
  );

  const state = useMemo<AssistantState>(
    () => ({
      open,
      sessions,
      activeSessionId,
      messages,
      usage,
      sending,
      historyLoading,
      serviceError,
      retryText,
      path: location.pathname,
      user,
      onlineUsers,
    }),
    [
      activeSessionId,
      historyLoading,
      location.pathname,
      messages,
      onlineUsers,
      open,
      retryText,
      sending,
      serviceError,
      sessions,
      usage,
      user,
    ],
  );

  return (
    <ActionsContext.Provider value={actions}>
      <StateContext.Provider value={state}>{children}</StateContext.Provider>
    </ActionsContext.Provider>
  );
}

export function useAssistantActions(): AssistantActions {
  const value = useContext(ActionsContext);
  if (!value) throw new Error("useAssistantActions must be used inside AssistantProvider");
  return value;
}

export function useAssistantState(): AssistantState {
  const value = useContext(StateContext);
  if (!value) throw new Error("useAssistantState must be used inside AssistantProvider");
  return value;
}

export function useAssistantPageBridge(input: {
  page: string;
  tab?: string;
  search?: string;
  visibleCount?: number;
  controls?: PageBridgeControls;
}) {
  const actions = useAssistantActions();
  const controlsRef = useRef(input.controls);
  const idRef = useRef(uid("page"));
  useEffect(() => {
    controlsRef.current = input.controls;
  }, [input.controls]);
  useEffect(() => {
    return actions.registerPage({
      id: idRef.current,
      page: input.page,
      tab: input.tab,
      search: input.search,
      visibleCount: input.visibleCount,
      controls: {
        setTab: (value) => controlsRef.current?.setTab?.(value),
        setSearch: (value) => controlsRef.current?.setSearch?.(value),
        openDraft: (value) => controlsRef.current?.openDraft?.(value),
      },
    });
  }, [
    actions,
    input.page,
    input.search,
    input.tab,
    input.visibleCount,
  ]);
}
