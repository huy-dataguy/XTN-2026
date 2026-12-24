import { session } from "../shared/api";
import type {
  AssistantEvent,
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
  let response: Response;
  try {
    response = await fetch(`${base}${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        Authorization: `Bearer ${token}`,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: requestSignal(signal),
    });
  } catch (error) {
    if ((error as Error).name === "AbortError") throw error;
    throw new AssistantError(0, "NETWORK_ERROR", NETWORK_ERROR_MESSAGE);
  }
  if (!response.ok) throw await parseError(response);
  return (await response.json()) as T;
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
  let response: Response;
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
  }, 30000);
  try {
    response = await fetch(`${base}/api/v1/assistant/chat/stream`, {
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
  } catch (error) {
    clearTimeout(connectTimer);
    signal?.removeEventListener("abort", abortFromUser);
    if (timedOut) throw new AssistantError(0, "NETWORK_ERROR", NETWORK_ERROR_MESSAGE);
    if ((error as Error).name === "AbortError") throw error;
    throw new AssistantError(0, "NETWORK_ERROR", NETWORK_ERROR_MESSAGE);
  }
  if (!response.ok) {
    signal?.removeEventListener("abort", abortFromUser);
    throw await parseError(response);
  }
  if (!response.body) {
    signal?.removeEventListener("abort", abortFromUser);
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
  } finally {
    reader.releaseLock();
    signal?.removeEventListener("abort", abortFromUser);
  }
}

export const assistantClient = {
  bootstrap: () =>
    assistantApi<{ usage: UsageInfo; sessions: SessionSummary[] }>(
      "/api/v1/assistant/bootstrap",
    ),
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
};
