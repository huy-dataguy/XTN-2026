import {
  memo,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { Dialog } from "../shared/ui";
import "./assistant.css";
import Markdown from "./Markdown";
import { preconnectAssistant } from "./client";
import {
  AlertIcon,
  BotIcon,
  CheckIcon,
  CloseIcon,
  GiftBoxIcon,
  HistoryIcon,
  PlusIcon,
  SendIcon,
  SparkleIcon,
  StopIcon,
  TrashIcon,
} from "./icons";
import {
  useAssistantActions,
  useAssistantState,
} from "./AssistantProvider";
import type {
  ActionPayload,
  ChatMessage,
  OrderDraftPayload,
  Proposal,
  ProposalStatus,
} from "./types";

const money = (value?: number | null) => {
  if (value == null) return "—";
  return `${new Intl.NumberFormat("vi-VN").format(value)} đ`;
};

const compact = (value: number) => {
  if (value >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1).replace(".", ",")}tr`;
  }
  if (value >= 1_000) {
    const digits = value >= 100_000 ? 0 : 1;
    return `${(value / 1_000).toFixed(digits).replace(".", ",")}k`;
  }
  return String(value);
};

const shortDate = (value?: string) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
};

const dayLabel = (value?: string) => {
  if (!value) return "—";
  const date = new Date(`${value}T00:00:00+07:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit" }).format(
    date,
  );
};

const STATUS_LABEL: Record<ProposalStatus, string> = {
  OPEN: "Chưa thực hiện",
  CONFIRMING: "Đang thực hiện…",
  CONFIRMED: "Đã xác nhận",
  REJECTED: "Đã bỏ qua",
  EXPIRED: "Hết hạn",
  FAILED: "Thất bại",
  CONSUMED: "Đã xử lý",
};

function statusClass(status: ProposalStatus): string {
  if (status === "OPEN" || status === "CONFIRMING") return "open";
  if (status === "CONFIRMED" || status === "CONSUMED") return "done";
  if (status === "REJECTED" || status === "EXPIRED") return "muted";
  return "failed";
}

function displayValue(value: unknown): string {
  if (value == null) return "—";
  if (typeof value === "boolean") return value ? "Có" : "Không";
  if (typeof value === "number") return new Intl.NumberFormat("vi-VN").format(value);
  if (typeof value === "string") return value;
  return JSON.stringify(value, null, 2);
}

function humanKey(key: string): string {
  return key
    .replace(/([A-Z])/g, " $1")
    .replace(/_/g, " ")
    .replace(/^\w/, (char) => char.toUpperCase())
    .trim();
}

function ActionConfirmDialog({
  proposal,
  payload,
  open,
  onClose,
}: {
  proposal: Proposal;
  payload: ActionPayload;
  open: boolean;
  onClose: () => void;
}) {
  const actions = useAssistantActions();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const details = payload.body || payload.pathParams || {};
  const entries = Object.entries(details).filter(([, value]) => value !== undefined);
  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await actions.confirmProposal(proposal.proposalId);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Không thực hiện được thao tác",
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onClose={() => {
        if (!busy) onClose();
      }}
      title={payload.title || proposal.title || "Xác nhận thao tác"}
      footer={
        <>
          <button
            type="button"
            className="btn ghost"
            disabled={busy}
            onClick={onClose}
          >
            Hủy
          </button>
          <button
            type="button"
            className={`btn ${payload.destructive ? "danger" : "primary"}`}
            disabled={busy || proposal.status !== "OPEN"}
            onClick={() => void confirm()}
          >
            {busy ? "Đang thực hiện…" : "Xác nhận thực hiện"}
          </button>
        </>
      }
    >
      <div className="ai-confirm">
        {payload.destructive && (
          <div className="ai-warn-box" role="alert">
            <AlertIcon size={17} />
            <span>
              Thao tác này thay đổi hoặc xóa dữ liệu XTN thật và có thể không hoàn tác
              được.
            </span>
          </div>
        )}
        <p className="dialog-text">{payload.summary}</p>
        <dl className="ai-confirm-grid">
          <dt>Thao tác</dt>
          <dd>{payload.operationId}</dd>
          <dt>API</dt>
          <dd>
            <code>{payload.method}</code> {payload.path}
          </dd>
          {payload.query && Object.keys(payload.query).length > 0 && (
            <>
              <dt>Tham số URL</dt>
              <dd>
                <pre className="ai-json">
                  {JSON.stringify(payload.query, null, 2)}
                </pre>
              </dd>
            </>
          )}
          {entries.length > 0 && (
            <>
              <dt>Dữ liệu gửi đi</dt>
              <dd>
                <div className="ai-confirm-fields">
                  {entries.map(([key, value]) => (
                    <div key={key} className="ai-confirm-field">
                      <span>{humanKey(key)}</span>
                      <strong>
                        {typeof value === "object" && value !== null ? (
                          <pre className="ai-json">
                            {JSON.stringify(value, null, 2)}
                          </pre>
                        ) : (
                          displayValue(value)
                        )}
                      </strong>
                    </div>
                  ))}
                </div>
              </dd>
            </>
          )}
          {payload.notes && (
            <>
              <dt>Lưu ý</dt>
              <dd>{payload.notes}</dd>
            </>
          )}
        </dl>
        {payload.confirmation && (
          <p className="fine-print">{payload.confirmation}</p>
        )}
        {error && (
          <div className="ai-inline-error" role="alert">
            <AlertIcon size={15} /> {error}
          </div>
        )}
      </div>
    </Dialog>
  );
}

function ProposalCard({
  proposal,
  onOpenOrder,
}: {
  proposal: Proposal;
  onOpenOrder: (proposal: Proposal) => void;
}) {
  const actions = useAssistantActions();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const status = proposal.status || "OPEN";
  const expires = proposal.expiresAt ? shortDate(proposal.expiresAt) : "";

  if (proposal.kind === "order_draft") {
    const payload = proposal.payload as Partial<OrderDraftPayload>;
    const items = payload.items || [];
    const gifts = payload.gifts || [];
    return (
      <div className={`ai-proposal ai-proposal-order is-${statusClass(status)}`}>
        <div className="ai-proposal-head">
          <div>
            <span className="ai-proposal-eyebrow">Đề xuất đơn cấp hàng</span>
            <strong>
              {payload.orderWeekNumber
                ? `Tuần ${payload.orderWeekNumber}`
                : "Tuần đang mở"}
              {payload.orderWeekStart && payload.orderWeekEnd
                ? ` · ${dayLabel(payload.orderWeekStart)}–${dayLabel(payload.orderWeekEnd)}`
                : ""}
            </strong>
          </div>
          <span className={`ai-badge ${statusClass(status)}`}>
            {status === "OPEN" ? "Chưa tạo đơn" : STATUS_LABEL[status]}
          </span>
        </div>
        <div className="ai-proposal-lines">
          {items.map((item, index) => (
            <div className="ai-proposal-line" key={`${item.productId}-${index}`}>
              <span>
                {item.productName || item.productId}
                <small> × {item.quantity}</small>
              </span>
              <strong>
                {money(
                  item.lineTotal ??
                    (item.unitPrice || 0) * (item.quantity || 0),
                )}
              </strong>
            </div>
          ))}
          {gifts.map((gift, index) => (
            <div
              className="ai-proposal-line gift"
              key={`gift-${gift.giftItemId || gift.giftName}-${index}`}
            >
              <span>
                <GiftBoxIcon size={13} /> {gift.giftName || "Quà tặng kèm"}
                <small> × {gift.quantity}</small>
              </span>
              <small>Quà tặng kèm</small>
            </div>
          ))}
        </div>
        {payload.totalAmount != null && (
          <div className="ai-proposal-total">
            <span>Tạm tính</span>
            <strong>{money(payload.totalAmount)}</strong>
          </div>
        )}
        {payload.warnings && payload.warnings.length > 0 && (
          <ul className="ai-proposal-warnings">
            {payload.warnings.map((warning, index) => (
              <li key={index}>{warning}</li>
            ))}
          </ul>
        )}
        {proposal.error?.message && (
          <div className="ai-inline-error" role="alert">
            <AlertIcon size={15} /> {proposal.error.message}
          </div>
        )}
        <div className="ai-proposal-actions">
          {status === "OPEN" ? (
            <>
              <button
                type="button"
                className="btn primary sm"
                onClick={() => onOpenOrder(proposal)}
              >
                Mở form xác nhận
              </button>
              <button
                type="button"
                className="btn ghost sm"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  await actions.rejectProposal(proposal.proposalId);
                  setBusy(false);
                }}
              >
                Bỏ qua
              </button>
              <small>Trợ lý chưa tạo đơn — bạn kiểm tra rồi bấm Gửi yêu cầu.</small>
            </>
          ) : (
            <small>
              {status === "CONSUMED"
                ? "Bạn đã gửi yêu cầu từ đề xuất này."
                : status === "CONFIRMED"
                  ? "Đơn đã được tạo và xác nhận."
                  : expires
                    ? `Hết hạn: ${expires}`
                    : ""}
            </small>
          )}
        </div>
        {status === "OPEN" && expires && (
          <div className="ai-proposal-expiry">Đề xuất hết hạn lúc {expires}</div>
        )}
      </div>
    );
  }

  const payload = proposal.payload as Partial<ActionPayload>;
  const bodyEntries = Object.entries(payload.body || {}).filter(
    ([, value]) => value !== undefined,
  );
  const visibleEntries = bodyEntries.slice(0, 4);
  return (
    <>
      <div className={`ai-proposal ai-proposal-action is-${statusClass(status)}`}>
        <div className="ai-proposal-head">
          <div>
            <span className="ai-proposal-eyebrow">
              {payload.destructive ? "Thao tác nguy hiểm" : "Đề xuất thao tác"}
            </span>
            <strong>{payload.title || proposal.title}</strong>
          </div>
          <span className={`ai-badge ${statusClass(status)}`}>
            {STATUS_LABEL[status]}
          </span>
        </div>
        {payload.summary && <p className="ai-proposal-summary">{payload.summary}</p>}
        <div className="ai-proposal-api">
          <code>{payload.method}</code>
          <span>{payload.path}</span>
        </div>
        {visibleEntries.length > 0 && (
          <div className="ai-proposal-fields">
            {visibleEntries.map(([key, value]) => (
              <div key={key}>
                <span>{humanKey(key)}</span>
                <strong>
                  {typeof value === "object" && value !== null
                    ? JSON.stringify(value)
                    : displayValue(value)}
                </strong>
              </div>
            ))}
            {bodyEntries.length > 4 && (
              <small>+{bodyEntries.length - 4} trường khác trong hộp xác nhận</small>
            )}
          </div>
        )}
        {proposal.error?.message && (
          <div className="ai-inline-error" role="alert">
            <AlertIcon size={15} /> {proposal.error.message}
          </div>
        )}
        <div className="ai-proposal-actions">
          {status === "OPEN" ? (
            <>
              <button
                type="button"
                className={`btn sm ${payload.destructive ? "danger" : "primary"}`}
                onClick={() => setConfirmOpen(true)}
              >
                Xem &amp; xác nhận
              </button>
              <button
                type="button"
                className="btn ghost sm"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  await actions.rejectProposal(proposal.proposalId);
                  setBusy(false);
                }}
              >
                Bỏ qua
              </button>
              <small>Trợ lý chưa thực hiện thao tác này.</small>
            </>
          ) : status === "CONFIRMED" ? (
            <small>
              <CheckIcon size={14} /> Đã thực hiện xong và ghi nhận vào XTN.
            </small>
          ) : (
            <small>
              {expires ? `Hạn xác nhận: ${expires}` : ""}
            </small>
          )}
        </div>
      </div>
      <ActionConfirmDialog
        proposal={proposal}
        payload={payload as ActionPayload}
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
      />
    </>
  );
}

const MessageBubble = memo(function MessageBubble({
  message,
  onOpenOrder,
}: {
  message: ChatMessage;
  onOpenOrder: (proposal: Proposal) => void;
}) {
  const actions = useAssistantActions();
  if (message.role === "user") {
    return (
      <div className="ai-msg ai-msg-user">
        <div className="ai-bubble">{message.content}</div>
      </div>
    );
  }
  const hasContent = message.content.trim().length > 0;
  const hasProposals = (message.proposals || []).length > 0;
  return (
    <div className="ai-msg ai-msg-assistant">
      <div className="ai-avatar" aria-hidden="true">
        <BotIcon size={17} />
      </div>
      <div className="ai-msg-body">
        {message.steps && message.steps.length > 0 && (
          <details className="ai-steps-details">
            <summary>
              <span>Chi tiết tra cứu</span>
              <small>{message.steps.length} bước</small>
            </summary>
            <div className="ai-steps" aria-label="Các bước tra cứu">
              {message.steps.map((step) => (
                <div key={step.id} className={`ai-step ${step.status}`}>
                  <span className="ai-step-icon">
                    {step.status === "running" ? (
                      <span className="ai-spinner" />
                    ) : step.status === "done" ? (
                      <CheckIcon size={12} />
                    ) : (
                      <AlertIcon size={12} />
                    )}
                  </span>
                  <span>{step.label}</span>
                  {step.durationMs != null && step.status !== "running" && (
                    <small>{Math.max(0.1, step.durationMs / 1000).toFixed(1)}s</small>
                  )}
                </div>
              ))}
            </div>
          </details>
        )}
        {hasContent && (
          <div className={`ai-bubble ai-bubble-assistant${message.refused ? " refused" : ""}`}>
            <Markdown text={message.content} />
          </div>
        )}
        {message.pending && !hasContent && (
          <div className="ai-typing" aria-label="Trợ lý đang trả lời">
            <span />
            <span />
            <span />
          </div>
        )}
        {hasProposals &&
          (message.proposals || []).map((proposal) => (
            <ProposalCard
              key={proposal.proposalId}
              proposal={proposal}
              onOpenOrder={onOpenOrder}
            />
          ))}
        {message.error && (
          <div className="ai-inline-error" role="alert">
            <AlertIcon size={15} />
            <div>
              <span>{message.error.message}</span>
              {message.error.retryable && (
                <button
                  type="button"
                  className="ai-link-btn"
                  onClick={() => actions.retryLast()}
                >
                  Thử lại
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
});

function suggestionsFor(path: string, role: string): string[] {
  const admin = role === "ADMIN";
  const map: Record<string, string[]> = {
    "/": admin
      ? [
          "Tóm tắt bảng thi đua tuần này",
          "Ban nào đang dẫn đầu?",
          "Tuần này còn ai chưa đạt KPI?",
          "Doanh thu tuần gần nhất thế nào?",
        ]
      : [
          "Đơn của tôi tuần này thế nào?",
          "Tôi đã đặt những gì?",
          "Tuần này còn mở không?",
          "Thành tích của tôi tuần này",
        ],
    "/orders": admin
      ? [
          "Đơn nào đang chờ duyệt?",
          "Đơn nào đã duyệt nhưng chưa nhận?",
          "Tổng hợp đơn tuần này",
          "Thành viên nào chưa đặt hàng tuần này?",
        ]
      : [
          "Đơn của tôi tuần này thế nào?",
          "Có đơn nào chưa nhận hàng không?",
          "Tuần này còn mở không?",
          "Tìm sản phẩm để đặt hàng",
        ],
    "/inventory": [
      "Tồn kho hiện tại thế nào?",
      "Sản phẩm nào sắp hết hàng?",
      "Danh sách sản phẩm đang cấp",
      "Sản phẩm nào đã xóa?",
    ],
    "/members": [
      "Có bao nhiêu thành viên đang hoạt động?",
      "Danh sách thành viên theo ban",
      "Tìm thành viên Ngọc",
      "Những ban nào đang có thành viên?",
    ],
    "/finance": [
      "Tổng thu chi hiện tại thế nào?",
      "Giao dịch gần đây gồm những gì?",
      "Các nhãn giao dịch đang dùng",
      "Tổng thu và tổng chi tháng này",
    ],
    "/tasks": [
      "Danh sách công việc hiện tại",
      "Công việc nào đang làm?",
      "Tạo công việc kiểm kê kho",
    ],
    "/logs": [
      "Lịch sử khóa mở tuần gần đây",
      "Ai vừa sửa xác nhận nhận hàng?",
      "Tuần nào đã được mở lại?",
      "Các thay đổi đơn gần đây",
    ],
    "/settings": [
      "Tuần nào đang mở?",
      "Cấu hình KPI hiện tại thế nào?",
      "Trạng thái dữ liệu cần chuyển đổi",
    ],
  };
  if (map[path]) return map[path];
  return admin
    ? ["Đơn nào đang chờ duyệt?", "Tồn kho hiện tại thế nào?", "Tuần này còn ai chưa đạt KPI?"]
    : ["Đơn của tôi tuần này thế nào?", "Tuần này còn mở không?", "Tìm sản phẩm để đặt hàng"];
}

function HistoryPanel({
  onClose,
}: {
  onClose: () => void;
}) {
  const state = useAssistantState();
  const actions = useAssistantActions();
  return (
    <div className="ai-history">
      <div className="ai-history-head">
        <strong>Lịch sử hội thoại</strong>
        <button type="button" className="ai-icon-btn" onClick={onClose} aria-label="Đóng lịch sử">
          <CloseIcon size={17} />
        </button>
      </div>
      {state.sessions.length === 0 ? (
        <div className="ai-history-empty">
          <HistoryIcon size={26} />
          <p>Chưa có cuộc trò chuyện nào.</p>
        </div>
      ) : (
        <ul className="ai-session-list">
          {state.sessions.map((session) => (
            <li
              key={session.id}
              className={session.id === state.activeSessionId ? "active" : ""}
            >
              <button
                type="button"
                className="ai-session-main"
                onClick={() => {
                  void actions.selectSession(session.id);
                  onClose();
                }}
              >
                <strong>{session.title || "Cuộc trò chuyện mới"}</strong>
                <small>{shortDate(session.updatedAt)}</small>
              </button>
              <button
                type="button"
                className="ai-icon-btn danger"
                aria-label={`Xóa ${session.title || "cuộc trò chuyện"}`}
                title="Xóa cuộc trò chuyện"
                onClick={() => void actions.deleteSession(session.id)}
              >
                <TrashIcon size={15} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function AssistantWidget({
  suspended = false,
}: {
  suspended?: boolean;
}) {
  const state = useAssistantState();
  const actions = useAssistantActions();
  const [draft, setDraft] = useState("");
  const [showHistory, setShowHistory] = useState(false);
  const messagesRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const isAdmin = state.user.role === "ADMIN";
  const maxChars = state.usage?.maxMessageChars || 2500;
  const quotaExhausted =
    !suspended &&
    !!state.usage &&
    (state.usage.remainingRequests <= 0 || state.usage.remainingTokens <= 0);

  useEffect(() => {
    if (!state.open) return;
    const element = messagesRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [state.open, state.messages, showHistory]);

  useEffect(() => {
    if (!state.open) return;
    const handle = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        setShowHistory(false);
        actions.closeAssistant();
      }
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, [actions, state.open]);

  useEffect(() => {
    if (state.open && !showHistory) {
      textareaRef.current?.focus();
    }
  }, [state.open, showHistory]);

  if (!state.open) {
    return (
      <button
        type="button"
        className="ai-launcher"
        onPointerEnter={preconnectAssistant}
        onFocus={preconnectAssistant}
        onTouchStart={preconnectAssistant}
        onClick={() => {
          preconnectAssistant();
          setShowHistory(false);
          actions.openAssistant();
        }}
        aria-label="Mở trợ lý XTN"
        aria-haspopup="dialog"
      >
        <span className="ai-launcher-icon">
          <SparkleIcon size={20} />
        </span>
        <span>Trợ lý</span>
      </button>
    );
  }

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    const text = draft.trim();
    if (suspended || !text || state.sending || state.historyLoading || quotaExhausted)
      return;
    setDraft("");
    if (textareaRef.current) textareaRef.current.style.height = "auto";
    void actions.sendMessage(text);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  };

  const suggestions = suggestionsFor(state.path, state.user.role);

  return (
    <aside
      className="ai-panel"
      role="dialog"
      aria-label="Trợ lý XTN"
      data-testid="assistant-panel"
    >
      <header className="ai-head">
        <div className="ai-brand">
          <span className="ai-logo">
            <SparkleIcon size={18} />
          </span>
          <div>
            <strong>Trợ lý XTN</strong>
            <small title="Số người đang mở trợ lý trong 30 giây gần nhất">
              {suspended
                ? "Dịch vụ AI đang tạm ngưng"
                : `${isAdmin ? "Chủ cửa hàng" : "Thành viên"} · ${
                    state.onlineUsers != null
                      ? `${state.onlineUsers} người đang chat`
                      : "chỉ hỗ trợ nghiệp vụ XTN"
                  }`}
            </small>
          </div>
        </div>
        <div className="ai-head-actions">
          <button
            type="button"
            className="ai-icon-btn"
            title="Cuộc trò chuyện mới"
            aria-label="Cuộc trò chuyện mới"
            disabled={suspended}
            onClick={() => {
              setShowHistory(false);
              setDraft("");
              actions.newChat();
              textareaRef.current?.focus();
            }}
          >
            <PlusIcon size={18} />
          </button>
          <button
            type="button"
            className={`ai-icon-btn${showHistory ? " active" : ""}`}
            title="Lịch sử hội thoại"
            aria-label="Lịch sử hội thoại"
            aria-pressed={showHistory}
            disabled={suspended}
            onClick={() => setShowHistory((value) => !value)}
          >
            <HistoryIcon size={18} />
          </button>
          <button
            type="button"
            className="ai-icon-btn"
            title="Đóng (Esc)"
            aria-label="Đóng trợ lý"
            onClick={() => {
              setShowHistory(false);
              actions.closeAssistant();
            }}
          >
            <CloseIcon size={18} />
          </button>
        </div>
      </header>

      {showHistory ? (
        <HistoryPanel onClose={() => setShowHistory(false)} />
      ) : (
        <>
          {suspended && (
            <div className="ai-banner warn" role="status">
              <AlertIcon size={16} />
              <span>
                Dịch vụ AI đang tạm ngưng. Bạn vẫn có thể sử dụng các chức năng
                khác bình thường.
              </span>
            </div>
          )}
          {state.serviceError && !suspended && (
            <div className="ai-banner error" role="alert">
              <AlertIcon size={16} />
              <span>{state.serviceError}</span>
              <button
                type="button"
                className="ai-link-btn"
                onClick={() => {
                  void actions.refreshShell();
                }}
              >
                Thử lại
              </button>
            </div>
          )}
          <div className="ai-messages" ref={messagesRef}>
            {suspended ? (
              <div className="ai-empty">
                <div className="ai-empty-icon">
                  <SparkleIcon size={24} />
                </div>
                <h3>Trợ lý AI đang tạm ngưng</h3>
                <p>
                  Bản demo chưa bật dịch vụ trợ lý AI. Bạn vẫn có thể xem và sử dụng
                  tất cả chức năng khác của hệ thống.
                </p>
                <p className="ai-empty-note">Vui lòng quay lại sau.</p>
              </div>
            ) : state.historyLoading ? (
              <div className="ai-history-loading">
                <span className="ai-spinner" /> Đang tải hội thoại…
              </div>
            ) : state.messages.length === 0 ? (
              <div className="ai-empty">
                <div className="ai-empty-icon">
                  <SparkleIcon size={24} />
                </div>
                <h3>Xin chào {state.user.name.split(" ").slice(-1)[0] || "bạn"} 👋</h3>
                <p>
                  Tôi có thể tra cứu đơn hàng, tuần đặt hàng, KPI, kho, đội ngũ, thu chi
                  và đề xuất thao tác để bạn xác nhận. Tôi chỉ hỗ trợ công việc XTN.
                </p>
                <div className="ai-suggestions">
                  {suggestions.map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      className="ai-chip"
                      disabled={state.sending || quotaExhausted}
                      onClick={() => void actions.sendMessage(suggestion)}
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
                <p className="ai-empty-note">
                  Trợ lý chỉ đọc dữ liệu theo quyền của bạn. Mọi thao tác ghi đều cần
                  bạn xác nhận trong giao diện.
                </p>
              </div>
            ) : (
              state.messages.map((message) => (
                <MessageBubble
                  key={message.id}
                  message={message}
                  onOpenOrder={actions.openOrderDraft}
                />
              ))
            )}
          </div>

          {quotaExhausted && !suspended && (
            <div className="ai-banner warn" role="status">
              <AlertIcon size={16} />
              <span>
                Bạn đã dùng hết hạn mức trợ lý hôm nay. Hạn mức được đặt lại vào ngày
                mai.
              </span>
            </div>
          )}

          <form className="ai-composer" onSubmit={submit}>
            <div className="ai-input-wrap">
              <textarea
                ref={textareaRef}
                value={draft}
                onChange={(event) => {
                  setDraft(event.target.value.slice(0, maxChars));
                  const element = event.currentTarget;
                  element.style.height = "auto";
                  element.style.height = `${Math.min(element.scrollHeight, 132)}px`;
                }}
                onKeyDown={onKeyDown}
                placeholder={
                  suspended
                    ? "Dịch vụ AI đang tạm ngưng"
                    : quotaExhausted
                      ? "Đã hết hạn mức hôm nay"
                      : "Hỏi về đơn hàng, KPI, kho… (Enter để gửi)"
                }
                aria-label="Nhập tin nhắn cho trợ lý XTN"
                rows={1}
                maxLength={maxChars}
                disabled={suspended || state.historyLoading || quotaExhausted}
              />
              {draft.length > maxChars * 0.8 && (
                <span className="ai-char-count">
                  {draft.length}/{maxChars}
                </span>
              )}
            </div>
            {state.sending ? (
              <button
                type="button"
                className="ai-send-btn stop"
                onClick={actions.stopStreaming}
                aria-label="Dừng phản hồi"
                title="Dừng phản hồi"
              >
                <StopIcon size={16} />
              </button>
            ) : (
              <button
                type="submit"
                className="ai-send-btn"
                disabled={
                  suspended ||
                  !draft.trim() ||
                  state.historyLoading ||
                  quotaExhausted
                }
                aria-label="Gửi tin nhắn"
                title="Gửi tin nhắn"
              >
                <SendIcon size={17} />
              </button>
            )}
          </form>
          <div className="ai-footnote">
            {suspended ? (
              <span>Dịch vụ AI đang tạm ngưng.</span>
            ) : state.serviceError ? (
              <span>Trợ lý hiện không khả dụng.</span>
            ) : state.usage ? (
              <>
                <span>
                  Hôm nay: {state.usage.requests}/{state.usage.requestLimit} yêu cầu
                </span>
                <span>
                  {compact(state.usage.tokens)}/{compact(state.usage.tokenLimit)} token
                </span>
                <span>{state.usage.rateLimitPerMinute} yêu cầu/phút</span>
              </>
            ) : (
              <span>Đang tải hạn mức sử dụng…</span>
            )}
          </div>
        </>
      )}
    </aside>
  );
}
