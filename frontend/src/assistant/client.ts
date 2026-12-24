import { session } from "../shared/api";
import type {
  AdminAssistantOverview,
  AdminAssistantQuota,
  AdminAssistantSessionDetail,
  AdminAssistantSessionPage,
  AssistantEvent,
  PresenceInfo,
  Proposal,
  ServerMessage,
  SessionSummary,
  UsageInfo,
} from "./types";

export function resolveAssistantBase(): string {
  const configured = (import.meta.env.VITE_ASSISTANT_URL || "").trim();
  if (configured) return configured.replace(/\/$/, "");
  // Local development keeps the same-machine default; production builds must
  // set VITE_ASSISTANT_URL explicitly (or the assistant stays disabled).
  if (import.meta.env.DEV) return "http://127.0.0.1:8300";
  return "";
}

export function isAssistantConfigured(): boolean {
  return resolveAssistantBase().length > 0;
}

let preconnectedOrigin: string | null = null;

/** Warm DNS/TLS before opening the panel without touching the laptop on page load. */
export function preconnectAssistant(): void {
  const base = resolveAssistantBase();
  if (!base || typeof document === "undefined") return;
  try {
    const origin = new URL(base).origin;
    if (preconnectedOrigin === origin) return;
    preconnectedOrigin = origin;
    const preconnect = document.createElement("link");
    preconnect.rel = "preconnect";
    preconnect.href = origin;
    preconnect.crossOrigin = "anonymous";
    document.head.appendChild(preconnect);
    const dns = document.createElement("link");
    dns.rel = "dns-prefetch";
    dns.href = origin;
    document.head.appendChild(dns);
  } catch {
    /* invalid URL is already handled on request */
  }
}

const NETWORK_ERROR_MESSAGE =
  "Không kết nối được trợ lý (máy chạy trợ lý có thể đang tắt hoặc kết nối chậm).";

const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));
const RETRYABLE_GATEWAY_STATUS = new Set([502, 503, 504]);

function requestSignal(signal?: AbortSignal, timeoutMs = 12000): AbortSignal | undefined {
  if (typeof AbortSignal === "undefined" || !("timeout" in AbortSignal)) return signal;
  const timeout = AbortSignal.timeout(timeoutMs);
  if (
    signal &&
    "any" in AbortSignal &&
    typeof (AbortSignal as { any?: unknown }).any === "function"
  ) {
    return AbortSignal.any([signal, timeout]);
  }
  return signal ?? timeout;
}

export class AssistantError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public retryAfterSeconds?: number,
  ) {
    super(message);
  }
}

async function parseError(response: Response): Promise<AssistantError> {
  let code = "ERROR";
  let message = "Không gọi được trợ lý XTN";
  let retryAfter: number | undefined;
  try {
    const data = (await response.json()) as {
      code?: string;
      message?: string;
      detail?: unknown;
      retryAfterSeconds?: number;
    };
    if (data && typeof data === "object") {
      if (typeof data.code === "string") code = data.code;
      if (typeof data.message === "string") message = data.message;
      if (typeof data.retryAfterSeconds === "number")
        retryAfter = data.retryAfterSeconds;
      if (!data.message && data.detail) {
        message =
          typeof data.detail === "string"
            ? data.detail
            : "Dữ liệu gửi lên không hợp lệ";
      }
    }
  } catch {
    /* keep default */
  }
  if (response.status === 401) {
    window.dispatchEvent(new Event("xtn:session-expired"));
  }
  return new AssistantError(response.status, code, message, retryAfter);
}

export async function assistantApi<T>(
  path: string,
  method = "GET",
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const base = resolveAssistantBase();
  if (!base) {
    throw new AssistantError(0, "NOT_CONFIGURED", "Trợ lý chưa được cấu hình.");
  }
  const token = session.get();
  if (!token) {
    throw new AssistantError(401, "UNAUTHENTICATED", "Cần đăng nhập XTN");
  }
  const isGet = method.toUpperCase() === "GET";
  const maxAttempts = isGet ? 3 : 1;
  let lastError: AssistantError | null = null;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (attempt > 0) await wait(attempt === 1 ? 600 : 1400);
    let response: Response;
    try {
      response = await fetch(`${base}${path}`, {
        method,
        headers: {
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          Authorization: `Bearer ${token}`,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: requestSignal(signal, isGet ? 7000 : 12000),
      });
    } catch (error) {
      if (signal?.aborted || (error as Error).name === "AbortError") throw error;
      lastError = new AssistantError(0, "NETWORK_ERROR", NETWORK_ERROR_MESSAGE);
      continue;
    }
    if (!response.ok) {
      const error = await parseError(response);
      if (isGet && RETRYABLE_GATEWAY_STATUS.has(error.status)) {
        lastError = error;
        continue;
      }
      throw error;
    }
    return (await response.json()) as T;
  }
  throw lastError ?? new AssistantError(0, "NETWORK_ERROR", NETWORK_ERROR_MESSAGE);
}

export async function streamChat(
  request: {
    sessionId?: string;
    message: string;
    context?: Record<string, unknown>;
  },
  onEvent: (event: AssistantEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const base = resolveAssistantBase();
  if (!base) {
    throw new AssistantError(0, "NOT_CONFIGURED", "Trợ lý chưa được cấu hình.");
  }
  const token = session.get();
  if (!token) {
    throw new AssistantError(401, "UNAUTHENTICATED", "Cần đăng nhập XTN");
  }
  let response: Response | null = null;
  let activeAbortFromUser: (() => void) | null = null;
  let lastError: AssistantError | null = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (attempt > 0) await wait(attempt === 1 ? 700 : 1500);
    const controller = new AbortController();
    let timedOut = false;
    const abortFromUser = () => controller.abort();
    if (signal) {
      if (signal.aborted) controller.abort();
      else signal.addEventListener("abort", abortFromUser, { once: true });
    }
    const connectTimer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 20000);
    const startedAt = Date.now();
    try {
      const candidate = await fetch(`${base}/api/v1/assistant/chat/stream`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          ...request,
          ...(request.sessionId ? { sessionId: request.sessionId } : {}),
        }),
        signal: controller.signal,
      });
      clearTimeout(connectTimer);
      if (!candidate.ok) {
        const error = await parseError(candidate);
        signal?.removeEventListener("abort", abortFromUser);
        if (attempt < 2 && RETRYABLE_GATEWAY_STATUS.has(error.status)) {
          lastError = error;
          continue;
        }
        throw error;
      }
      response = candidate;
      activeAbortFromUser = abortFromUser;
      break;
    } catch (error) {
      clearTimeout(connectTimer);
      signal?.removeEventListener("abort", abortFromUser);
      if (signal?.aborted || (!timedOut && (error as Error).name === "AbortError")) {
        throw error;
      }
      if (error instanceof AssistantError) throw error;
      lastError = new AssistantError(0, "NETWORK_ERROR", NETWORK_ERROR_MESSAGE);
      // Retry only fast connection failures (e.g. laptop waking / tunnel blip).
      // A long timeout can mean the request already reached the model, so do not
      // replay it and risk a duplicate message.
      if (attempt < 2 && Date.now() - startedAt < 6000) continue;
      break;
    }
  }
  if (!response) {
    throw lastError ?? new AssistantError(0, "NETWORK_ERROR", NETWORK_ERROR_MESSAGE);
  }
  if (!response.body) {
    if (activeAbortFromUser) signal?.removeEventListener("abort", activeAbortFromUser);
    throw new AssistantError(0, "STREAM_ERROR", "Trình duyệt không nhận được luồng phản hồi");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const consume = (chunk: string) => {
    for (const block of chunk.split("\n\n")) {
      const trimmed = block.trim();
      if (!trimmed) continue;
      const dataLines = trimmed
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trim());
      if (!dataLines.length) continue;
      try {
        const event = JSON.parse(dataLines.join("\n")) as AssistantEvent;
        onEvent(event);
      } catch {
        /* ignore malformed keep-alive/comment frames */
      }
    }
  };
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
      let boundary = buffer.indexOf("\n\n");
      while (boundary !== -1) {
        const block = buffer.slice(0, boundary + 2);
        buffer = buffer.slice(boundary + 2);
        consume(block);
        boundary = buffer.indexOf("\n\n");
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) consume(buffer);
  } catch (error) {
    if (signal?.aborted || (error as Error).name === "AbortError") throw error;
    throw new AssistantError(
      0,
      "STREAM_INTERRUPTED",
      "Kết nối bị gián đoạn giữa chừng. Bạn có thể bấm Thử lại.",
    );
  } finally {
    reader.releaseLock();
    if (activeAbortFromUser) signal?.removeEventListener("abort", activeAbortFromUser);
  }
}

export const assistantClient = {
  bootstrap: () =>
    assistantApi<{ usage: UsageInfo; sessions: SessionSummary[] }>(
      "/api/v1/assistant/bootstrap",
    ),
  presence: () =>
    assistantApi<PresenceInfo>("/api/v1/assistant/presence", "POST", {}),
  createSession: () =>
    assistantApi<SessionSummary>("/api/v1/assistant/sessions", "POST", {}),
  listSessions: () =>
    assistantApi<{ items: SessionSummary[] }>("/api/v1/assistant/sessions"),
  deleteSession: (id: string) =>
    assistantApi<{ ok: boolean }>(
      `/api/v1/assistant/sessions/${encodeURIComponent(id)}`,
      "DELETE",
    ),
  getMessages: (id: string) =>
    assistantApi<{ items: ServerMessage[] }>(
      `/api/v1/assistant/sessions/${encodeURIComponent(id)}/messages`,
    ),
  getUsage: () => assistantApi<UsageInfo>("/api/v1/assistant/usage"),
  getProposal: (id: string) =>
    assistantApi<Proposal>(`/api/v1/assistant/proposals/${encodeURIComponent(id)}`),
  confirmProposal: (id: string) =>
    assistantApi<{
      ok: boolean;
      proposalId: string;
      status: string;
      result?: unknown;
      replayed?: boolean;
    }>(
      `/api/v1/assistant/proposals/${encodeURIComponent(id)}/confirm`,
      "POST",
      {},
    ),
  rejectProposal: (id: string) =>
    assistantApi<{ ok: boolean; status: string }>(
      `/api/v1/assistant/proposals/${encodeURIComponent(id)}/reject`,
      "POST",
      {},
    ),
  consumeProposal: (id: string) =>
    assistantApi<{ ok: boolean; status: string }>(
      `/api/v1/assistant/proposals/${encodeURIComponent(id)}/consume`,
      "POST",
      {},
    ),
  adminOverview: (days: number) =>
    assistantApi<AdminAssistantOverview>(
      `/api/v1/assistant/admin/overview?days=${encodeURIComponent(String(days))}`,
    ),
  adminSessions: (params: {
    days: number;
    userId?: string;
    search?: string;
    limit?: number;
    offset?: number;
  }) => {
    const query = new URLSearchParams();
    query.set("days", String(params.days));
    if (params.userId) query.set("userId", params.userId);
    if (params.search) query.set("search", params.search);
    if (params.limit != null) query.set("limit", String(params.limit));
    if (params.offset != null) query.set("offset", String(params.offset));
    return assistantApi<AdminAssistantSessionPage>(
      `/api/v1/assistant/admin/sessions?${query.toString()}`,
    );
  },
  adminSessionMessages: (id: string) =>
    assistantApi<AdminAssistantSessionDetail>(
      `/api/v1/assistant/admin/sessions/${encodeURIComponent(id)}/messages`,
    ),
  adminSetQuota: (
    userId: string,
    quota: { dailyRequestLimit: number | null; dailyTokenLimit: number | null },
  ) =>
    assistantApi<AdminAssistantQuota>(
      `/api/v1/assistant/admin/members/${encodeURIComponent(userId)}/quota`,
      "PUT",
      quota,
    ),
  adminResetUsage: (userId: string) =>
    assistantApi<{ ok: boolean; userId: string; day: string }>(
      `/api/v1/assistant/admin/members/${encodeURIComponent(userId)}/reset-usage`,
      "POST",
      {},
    ),
};
