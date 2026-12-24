import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { api } from "../shared/api";
import type { Page, User } from "../shared/types";
import { assistantClient } from "../assistant/client";
import type {
  AdminAssistantMember,
  AdminAssistantSession,
} from "../assistant/types";
import {
  Badge,
  ConfirmDialog,
  Dialog,
  EmptyState,
  ErrorNotice,
  Field,
  Icon,
  PageHeader,
  Segmented,
  StatCard,
  date,
  initials,
} from "../shared/ui";

type AdminTab = "usage" | "logs";

const OVERVIEW_DAY_OPTIONS = [1, 7, 30];
const LOG_DAY_OPTIONS = [7, 30, 90, 365];
const LOG_PAGE_SIZE = 15;

function useDebouncedValue<T>(value: T, delay = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

function compactNumber(value: number) {
  if (value >= 1_000_000) {
    return `${(value / 1_000_000).toLocaleString("vi-VN", {
      maximumFractionDigits: 1,
    })}tr`;
  }
  if (value >= 1_000) {
    return `${(value / 1_000).toLocaleString("vi-VN", {
      maximumFractionDigits: 1,
    })}k`;
  }
  return value.toLocaleString("vi-VN");
}

function percent(used: number, limit: number) {
  if (limit <= 0) return 100;
  return Math.min(100, Math.round((used / limit) * 100));
}

function memberName(user: User | undefined, userId: string) {
  return user?.name || `Thành viên ${userId.slice(0, 8)}`;
}

type UsageRow = AdminAssistantMember & { user?: User };

function QuotaDialog({
  member,
  user,
  defaults,
  onClose,
}: {
  member: AdminAssistantMember;
  user?: User;
  defaults: { dailyRequestLimit: number; dailyTokenLimit: number };
  onClose: () => void;
}) {
  const client = useQueryClient();
  const [requestLimit, setRequestLimit] = useState(
    member.customRequestLimit != null ? String(member.customRequestLimit) : "",
  );
  const [tokenLimit, setTokenLimit] = useState(
    member.customTokenLimit != null ? String(member.customTokenLimit) : "",
  );
  const [validation, setValidation] = useState("");
  const formId = `quota-form-${member.userId}`;
  const mutation = useMutation({
    mutationFn: (body: {
      dailyRequestLimit: number | null;
      dailyTokenLimit: number | null;
    }) => assistantClient.adminSetQuota(member.userId, body),
    onSuccess: async () => {
      await client.invalidateQueries({
        predicate: (query) =>
          String(query.queryKey[0]).startsWith("assistant-admin"),
      });
      onClose();
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const requestText = requestLimit.trim();
    const tokenText = tokenLimit.trim();
    if (requestText && !/^\d+$/.test(requestText)) {
      setValidation("Số yêu cầu/ngày phải là số nguyên không âm.");
      return;
    }
    if (tokenText && !/^\d+$/.test(tokenText)) {
      setValidation("Số token/ngày phải là số nguyên không âm.");
      return;
    }
    const requestValue = requestText ? Number(requestText) : null;
    const tokenValue = tokenText ? Number(tokenText) : null;
    if (requestValue != null && requestValue > 100000) {
      setValidation("Số yêu cầu/ngày tối đa 100.000.");
      return;
    }
    if (tokenValue != null && tokenValue > 1_000_000_000) {
      setValidation("Số token/ngày tối đa 1.000.000.000.");
      return;
    }
    setValidation("");
    mutation.mutate({
      dailyRequestLimit: requestValue,
      dailyTokenLimit: tokenValue,
    });
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Hạn mức chat · ${memberName(user, member.userId)}`}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Hủy
          </button>
          <button
            type="submit"
            form={formId}
            className="btn primary"
            disabled={mutation.isPending}
          >
            {mutation.isPending ? "Đang lưu…" : "Lưu hạn mức"}
          </button>
        </>
      }
    >
      <p className="dialog-text">
        Hôm nay thành viên đã dùng{" "}
        <strong>{member.todayRequests.toLocaleString("vi-VN")}</strong> yêu cầu và{" "}
        <strong>{compactNumber(member.todayTokens)}</strong> token. Để trống một
        ô để dùng hạn mức mặc định hệ thống.
      </p>
      <form id={formId} onSubmit={submit}>
        <Field
          label="Yêu cầu tối đa mỗi ngày"
          hint={`Mặc định: ${defaults.dailyRequestLimit}`}
        >
          <input
            type="number"
            min={0}
            max={100000}
            step={1}
            inputMode="numeric"
            placeholder={`Mặc định (${defaults.dailyRequestLimit})`}
            value={requestLimit}
            onChange={(event) => setRequestLimit(event.target.value)}
          />
        </Field>
        <Field
          label="Token tối đa mỗi ngày"
          hint={`Mặc định: ${defaults.dailyTokenLimit}`}
        >
          <input
            type="number"
            min={0}
            max={1_000_000_000}
            step={1}
            inputMode="numeric"
            placeholder={`Mặc định (${compactNumber(defaults.dailyTokenLimit)})`}
            value={tokenLimit}
            onChange={(event) => setTokenLimit(event.target.value)}
          />
        </Field>
        <p className="fine-print">
          Đặt 0 để khóa chat của thành viên này. Hạn mức có hiệu lực ngay cho
          các yêu cầu tiếp theo; lịch sử chat không bị ảnh hưởng.
        </p>
        {validation && (
          <div className="notice error" role="alert">
            <Icon name="alert" size={16} />
            <span>{validation}</span>
          </div>
        )}
        {mutation.error && <ErrorNotice error={mutation.error} />}
        <div className="aa-quota-reset-row">
          <button
            type="button"
            className="btn sm"
            onClick={() => {
              setRequestLimit("");
              setTokenLimit("");
            }}
          >
            Về mặc định
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function UsagePanel({
  overview,
  overviewLoading,
  overviewError,
  onRetryOverview,
  rows,
  onEditQuota,
  onViewLogs,
  onResetUsage,
}: {
  overview: Awaited<ReturnType<typeof assistantClient.adminOverview>> | undefined;
  overviewLoading: boolean;
  overviewError: unknown;
  onRetryOverview: () => void;
  rows: UsageRow[];
  onEditQuota: (member: AdminAssistantMember, user?: User) => void;
  onViewLogs: (userId: string) => void;
  onResetUsage: (member: AdminAssistantMember, user?: User) => void;
}) {
  if (overviewError) {
    return <ErrorNotice error={overviewError} retry={onRetryOverview} />;
  }
  if (overviewLoading && !overview) {
    return <p className="loading">Đang tải thống kê sử dụng trợ lý…</p>;
  }
  if (!overview) return null;
  const defaults = overview.defaults;
  return (
    <>
      <div className="stat-grid">
        <StatCard
          label="Yêu cầu hôm nay"
          value={compactNumber(overview.totals.todayRequests)}
          hint={`${compactNumber(overview.totals.todayTokens)} token đã dùng`}
          icon="chat"
          tone="green"
        />
        <StatCard
          label={`Yêu cầu ${overview.days} ngày`}
          value={compactNumber(overview.totals.rangeRequests)}
          hint={`${compactNumber(overview.totals.rangeTokens)} token`}
          icon="tasks"
          tone="blue"
        />
        <StatCard
          label="Phiên chat"
          value={overview.totals.sessions.toLocaleString("vi-VN")}
          hint={`${overview.totals.messages.toLocaleString("vi-VN")} tin nhắn đã lưu`}
          icon="orders"
          tone="amber"
        />
        <StatCard
          label={`Hoạt động ${overview.days} ngày`}
          value={overview.totals.activeUsers.toLocaleString("vi-VN")}
          hint={`${overview.totals.rangeBlocked} yêu cầu bị chặn phạm vi`}
          icon="team"
          tone="gray"
        />
      </div>

      <section className="panel">
        <div className="section-head">
          <div>
            <h2>Sử dụng &amp; hạn mức theo thành viên</h2>
            <small>
              Mặc định: {defaults.dailyRequestLimit.toLocaleString("vi-VN")} yêu
              cầu/ngày · {compactNumber(defaults.dailyTokenLimit)} token/ngày ·{" "}
              {defaults.rateLimitPerMinute} yêu cầu/phút. Có thể đặt hạn mức
              riêng cho từng người.
            </small>
          </div>
          <Badge tone="blue">
            Từ {overview.fromDay} đến {overview.toDay}
          </Badge>
        </div>
        {!rows.length ? (
          <EmptyState
            icon="chat"
            title="Chưa có thành viên nào sử dụng trợ lý"
            description="Khi thành viên mở trò chuyện, mức sử dụng và hạn mức sẽ xuất hiện tại đây."
          />
        ) : (
          <div
            className="table-wrap"
            role="region"
            aria-label="Bảng dữ liệu, cuộn ngang để xem đầy đủ"
            tabIndex={0}
          >
            <table className="aa-table">
              <thead>
                <tr>
                  <th>Thành viên</th>
                  <th>Hôm nay</th>
                  <th>Trong kỳ</th>
                  <th>Hội thoại</th>
                  <th>Hoạt động cuối</th>
                  <th>Hạn mức</th>
                  <th aria-label="Thao tác" />
                </tr>
              </thead>
              <tbody>
                {rows.map((member) => {
                  const user = member.user;
                  const requestPercent = percent(
                    member.todayRequests,
                    member.requestLimit,
                  );
                  const tokenPercent = percent(
                    member.todayTokens,
                    member.tokenLimit,
                  );
                  const exhausted =
                    member.todayRequests >= member.requestLimit ||
                    member.todayTokens >= member.tokenLimit;
                  const customized =
                    member.customRequestLimit != null ||
                    member.customTokenLimit != null;
                  return (
                    <tr key={member.userId}>
                      <td>
                        <div className="aa-member-cell">
                          <span className="aa-avatar">
                            {user
                              ? initials(user.name)
                              : member.userId.slice(0, 2).toUpperCase()}
                          </span>
                          <div>
                            <strong>{memberName(user, member.userId)}</strong>
                            <small>
                              {user
                                ? `@${user.username}${user.group ? ` · ${user.group}` : ""}`
                                : member.userId}
                            </small>
                          </div>
                        </div>
                      </td>
                      <td>
                        <div className="aa-limit-cell">
                          <span className="aa-limit-line">
                            <strong
                              className={exhausted ? "danger-text" : ""}
                            >
                              {member.todayRequests.toLocaleString("vi-VN")}/
                              {member.requestLimit.toLocaleString("vi-VN")}
                            </strong>
                            {exhausted && <Badge tone="red">Hết hạn mức</Badge>}
                          </span>
                          <div className="aa-meter" aria-hidden="true">
                            <i
                              className={exhausted ? "over" : ""}
                              style={{ width: `${requestPercent}%` }}
                            />
                          </div>
                          <small>
                            {compactNumber(member.todayTokens)} /{" "}
                            {compactNumber(member.tokenLimit)} token
                          </small>
                          <div className="aa-meter thin" aria-hidden="true">
                            <i
                              className={tokenPercent >= 100 ? "over" : ""}
                              style={{ width: `${tokenPercent}%` }}
                            />
                          </div>
                        </div>
                      </td>
                      <td>
                        <strong>
                          {member.rangeRequests.toLocaleString("vi-VN")} yêu cầu
                        </strong>
                        <small className="aa-subline">
                          {compactNumber(member.rangeTokens)} token ·{" "}
                          {member.rangeBlocked} bị chặn
                        </small>
                      </td>
                      <td>
                        <strong>{member.sessions} phiên</strong>
                        <small className="aa-subline">
                          {member.messages} tin nhắn
                        </small>
                      </td>
                      <td>
                        {member.lastActiveAt ? (
                          <time dateTime={member.lastActiveAt}>
                            {date(member.lastActiveAt)}
                          </time>
                        ) : (
                          <span className="muted">Chưa hoạt động</span>
                        )}
                      </td>
                      <td>
                        {customized ? (
                          <Badge tone="amber">Tùy chỉnh</Badge>
                        ) : (
                          <Badge tone="gray">Mặc định</Badge>
                        )}
                        {member.quotaUpdatedAt && (
                          <small className="aa-subline">
                            Cập nhật {date(member.quotaUpdatedAt)}
                          </small>
                        )}
                      </td>
                      <td>
                        <div className="aa-row-actions">
                          <button
                            type="button"
                            className="btn sm"
                            onClick={() => onEditQuota(member, user)}
                          >
                            Sửa hạn mức
                          </button>
                          <button
                            type="button"
                            className="btn sm ghost"
                            onClick={() => onViewLogs(member.userId)}
                          >
                            Xem chat
                          </button>
                          {(member.todayRequests > 0 ||
                            member.todayTokens > 0 ||
                            member.todayBlocked > 0) && (
                            <button
                              type="button"
                              className="btn sm ghost"
                              onClick={() => onResetUsage(member, user)}
                            >
                              Đặt lại hôm nay
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

function LogsPanel({
  users,
  userMap,
  logDays,
  userId,
  search,
  offset,
  onChangeDays,
  onChangeUser,
  onChangeSearch,
  onResetFilters,
  onChangeOffset,
  onOpenSession,
}: {
  users: User[];
  userMap: Map<string, User>;
  logDays: number;
  userId: string;
  search: string;
  offset: number;
  onChangeDays: (days: number) => void;
  onChangeUser: (userId: string) => void;
  onChangeSearch: (value: string) => void;
  onResetFilters: () => void;
  onChangeOffset: (offset: number) => void;
  onOpenSession: (session: AdminAssistantSession) => void;
}) {
  const debouncedSearch = useDebouncedValue(search, 300);
  useEffect(() => {
    onChangeOffset(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedSearch, userId, logDays]);
  const query = useQuery({
    queryKey: [
      "assistant-admin-sessions",
      logDays,
      userId,
      debouncedSearch,
      offset,
    ],
    queryFn: () =>
      assistantClient.adminSessions({
        days: logDays,
        userId: userId || undefined,
        search: debouncedSearch || undefined,
        limit: LOG_PAGE_SIZE,
        offset,
      }),
    placeholderData: keepPreviousData,
  });
  const data = query.data;
  const hasFilters = Boolean(userId || search || logDays !== 30);

  return (
    <>
      <section className="panel log-filter-panel aa-filters">
        <div className="log-filter-top">
          <div className="search-box compact">
            <Icon name="search" size={16} />
            <input
              value={search}
              onChange={(event) => onChangeSearch(event.target.value)}
              placeholder="Tìm theo tiêu đề hoặc nội dung tin nhắn…"
              aria-label="Tìm trong lịch sử chat"
            />
          </div>
          <button
            type="button"
            className="btn sm"
            onClick={() => void query.refetch()}
            disabled={query.isFetching}
          >
            Làm mới
          </button>
        </div>
        <div className="log-filter-grid aa-log-filter-grid">
          <label className="log-filter-field">
            <span>Thành viên</span>
            <select
              className="toolbar-select"
              value={userId}
              onChange={(event) => onChangeUser(event.target.value)}
              aria-label="Lọc theo thành viên"
            >
              <option value="">Tất cả thành viên</option>
              {users.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.name} (@{user.username})
                </option>
              ))}
            </select>
          </label>
          <label className="log-filter-field">
            <span>Khoảng thời gian</span>
            <select
              className="toolbar-select"
              value={logDays}
              onChange={(event) => onChangeDays(Number(event.target.value))}
              aria-label="Lọc theo khoảng thời gian"
            >
              {LOG_DAY_OPTIONS.map((days) => (
                <option key={days} value={days}>
                  {days} ngày gần nhất
                </option>
              ))}
            </select>
          </label>
          <div className="log-filter-field aa-filter-note">
            <span>Ghi chú</span>
            <small>
              Hiển thị toàn bộ hội thoại của mọi thành viên; phiên đã bị thành
              viên tự xóa sẽ không còn nội dung.
            </small>
          </div>
        </div>
        {hasFilters && (
          <div className="log-filter-note">
            <small>Đang áp dụng bộ lọc.</small>
            <button type="button" className="btn sm ghost" onClick={onResetFilters}>
              Xóa bộ lọc
            </button>
          </div>
        )}
      </section>

      <div className="log-results-head">
        <div>
          <strong>Lịch sử chat của tất cả thành viên</strong>
          <small>
            Nội dung câu hỏi, câu trả lời, cảnh báo chặn phạm vi và đề xuất thao
            tác trong từng phiên.
          </small>
        </div>
        <div className="log-results-meta">
          {(query.isFetching || query.isPending) && (
            <span className="log-fetching" role="status">
              Đang tải…
            </span>
          )}
          {data && <Badge tone="blue">{data.total} phiên</Badge>}
        </div>
      </div>

      {query.error && (
        <ErrorNotice error={query.error} retry={() => void query.refetch()} />
      )}
      {query.isPending && <p className="loading">Đang tải lịch sử chat…</p>}
      {data && !data.items.length && (
        <EmptyState
          icon={hasFilters ? "search" : "chat"}
          title={
            hasFilters
              ? "Không có hội thoại phù hợp"
              : "Chưa có hội thoại nào"
          }
          description={
            hasFilters
              ? "Thử xóa bộ lọc hoặc mở rộng khoảng thời gian để xem thêm."
              : "Khi thành viên trò chuyện với trợ lý AI, toàn bộ phiên sẽ xuất hiện tại đây."
          }
        />
      )}
      <div className="aa-session-list">
        {data?.items.map((session) => {
          const owner = userMap.get(session.ownerUserId);
          return (
            <article className="aa-session-card" key={session.id}>
              <div className="aa-session-main">
                <div className="aa-member-cell">
                  <span className="aa-avatar">
                    {owner
                      ? initials(owner.name)
                      : session.ownerUserId.slice(0, 2).toUpperCase()}
                  </span>
                  <div>
                    <strong>{memberName(owner, session.ownerUserId)}</strong>
                    <small>
                      {owner ? `@${owner.username}` : session.ownerUserId}
                    </small>
                  </div>
                </div>
                <h3>{session.title || "Cuộc trò chuyện mới"}</h3>
                <p className="aa-session-preview">
                  {session.lastMessage || "Chưa có tin nhắn"}
                </p>
                <div className="aa-session-meta">
                  <Badge tone="green">{session.userMessages} câu hỏi</Badge>
                  <span>{session.messageCount} tin nhắn</span>
                  <span>Cập nhật {date(session.updatedAt)}</span>
                </div>
              </div>
              <button
                type="button"
                className="btn sm"
                onClick={() => onOpenSession(session)}
              >
                Xem hội thoại
              </button>
            </article>
          );
        })}
      </div>
      {data && data.total > 0 && (
        <div className="page-controls aa-pagination">
          <button
            type="button"
            className="btn sm"
            disabled={offset === 0}
            onClick={() =>
              onChangeOffset(Math.max(0, offset - LOG_PAGE_SIZE))
            }
          >
            <Icon name="left" size={15} /> Trước
          </button>
          <span>
            {offset + 1}–
            {Math.min(offset + LOG_PAGE_SIZE, data.total)} /{" "}
            {data.total.toLocaleString("vi-VN")}
          </span>
          <button
            type="button"
            className="btn sm"
            disabled={!data.hasMore}
            onClick={() => onChangeOffset(offset + LOG_PAGE_SIZE)}
          >
            Sau <Icon name="right" size={15} />
          </button>
        </div>
      )}
    </>
  );
}

function SessionDialog({
  sessionId,
  userMap,
  onClose,
}: {
  sessionId: string;
  userMap: Map<string, User>;
  onClose: () => void;
}) {
  const query = useQuery({
    queryKey: ["assistant-admin-session", sessionId],
    queryFn: () => assistantClient.adminSessionMessages(sessionId),
  });
  const detail = query.data;
  const ownerId = detail?.session.ownerUserId;
  const owner = ownerId ? userMap.get(ownerId) : undefined;
  return (
    <Dialog
      open
      onClose={onClose}
      wide
      title={
        detail
          ? `Hội thoại · ${memberName(owner, detail.session.ownerUserId)}`
          : "Chi tiết hội thoại"
      }
    >
      {query.isPending && <p className="loading">Đang tải hội thoại…</p>}
      {query.error && (
        <ErrorNotice error={query.error} retry={() => void query.refetch()} />
      )}
      {detail && (
        <>
          <div className="aa-chat-head">
            <div>
              <strong>{detail.session.title || "Cuộc trò chuyện mới"}</strong>
              <small>
                {owner
                  ? `${owner.name} (@${owner.username})`
                  : detail.session.ownerUserId}
              </small>
            </div>
            <div className="aa-session-meta">
              <Badge tone="blue">{detail.messages.length} tin nhắn</Badge>
              <span>Bắt đầu {date(detail.session.createdAt)}</span>
              <span>Cập nhật {date(detail.session.updatedAt)}</span>
            </div>
          </div>
          {detail.session.deleted && (
            <div className="notice">
              <Icon name="info" size={15} />
              <span>Phiên này đã bị thành viên xóa.</span>
            </div>
          )}
          {!detail.messages.length ? (
            <EmptyState
              icon="chat"
              title="Phiên chưa có tin nhắn"
              description="Tin nhắn sẽ hiện tại đây sau khi thành viên gửi câu hỏi."
            />
          ) : (
            <div className="aa-chat-log">
              {detail.messages.map((message) => (
                <article
                  key={message.id}
                  className={`aa-chat-msg ${message.role}${
                    message.refused ? " refused" : ""
                  }`}
                >
                  <header>
                    <strong>
                      {message.role === "user" ? "Thành viên" : "Trợ lý AI"}
                    </strong>
                    <time dateTime={message.createdAt}>
                      {date(message.createdAt)}
                    </time>
                  </header>
                  <p>{message.content}</p>
                  {(message.refused || message.proposals.length > 0) && (
                    <div className="aa-chat-tags">
                      {message.refused && (
                        <Badge tone="red">Bị chặn phạm vi</Badge>
                      )}
                      {message.proposals.map((proposal) => (
                        <Badge
                          key={proposal.proposalId}
                          tone={
                            proposal.status === "CONFIRMED"
                              ? "green"
                              : proposal.status === "FAILED" ||
                                  proposal.status === "REJECTED"
                                ? "red"
                                : "amber"
                          }
                        >
                          Đề xuất: {proposal.title || proposal.operationId} ·{" "}
                          {proposal.status}
                        </Badge>
                      ))}
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </>
      )}
    </Dialog>
  );
}

export default function AssistantAdmin() {
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const tab: AdminTab = params.get("tab") === "logs" ? "logs" : "usage";
  const rawDays = Number(params.get("days"));
  const days = OVERVIEW_DAY_OPTIONS.includes(rawDays) ? rawDays : 7;
  const rawLogDays = Number(params.get("logDays"));
  const logDays = LOG_DAY_OPTIONS.includes(rawLogDays) ? rawLogDays : 30;
  const userId = params.get("userId") || "";
  const search = params.get("q") || "";
  const sessionId = params.get("session") || "";
  const [offset, setOffset] = useState(0);
  const [editing, setEditing] = useState<{
    member: AdminAssistantMember;
    user?: User;
  } | null>(null);
  const [resetting, setResetting] = useState<{
    member: AdminAssistantMember;
    user?: User;
  } | null>(null);

  const setParam = (key: string, value: string, fallback = "") => {
    const next = new URLSearchParams(params);
    if (!value || value === fallback) next.delete(key);
    else next.set(key, value);
    setParams(next, { replace: true });
  };

  const usersQuery = useQuery({
    queryKey: ["assistant-admin-users"],
    queryFn: () => api<Page<User>>("/users?limit=200"),
    staleTime: 60000,
  });
  const users = useMemo(
    () => usersQuery.data?.items || [],
    [usersQuery.data],
  );
  const userMap = useMemo(
    () => new Map(users.map((user) => [user.id, user])),
    [users],
  );

  const overviewQuery = useQuery({
    queryKey: ["assistant-admin-overview", days],
    queryFn: () => assistantClient.adminOverview(days),
    enabled: tab === "usage",
    placeholderData: keepPreviousData,
  });
  const overview = overviewQuery.data;

  const rows = useMemo<UsageRow[]>(() => {
    const defaults = overview?.defaults || {
      dailyRequestLimit: 0,
      dailyTokenLimit: 0,
    };
    const fromApi = overview?.members || [];
    const seen = new Set(fromApi.map((member) => member.userId));
    const merged: UsageRow[] = fromApi.map((member) => ({
      ...member,
      user: userMap.get(member.userId),
    }));
    for (const user of users) {
      if (seen.has(user.id)) continue;
      merged.push({
        userId: user.id,
        todayRequests: 0,
        todayTokens: 0,
        todayBlocked: 0,
        rangeRequests: 0,
        rangeInputTokens: 0,
        rangeOutputTokens: 0,
        rangeTokens: 0,
        rangeBlocked: 0,
        sessions: 0,
        messages: 0,
        lastActiveAt: null,
        customRequestLimit: null,
        customTokenLimit: null,
        requestLimit: defaults.dailyRequestLimit,
        tokenLimit: defaults.dailyTokenLimit,
        quotaUpdatedAt: null,
        quotaUpdatedBy: null,
        user,
      });
    }
    return merged.sort((left, right) => {
      if (right.todayRequests !== left.todayRequests)
        return right.todayRequests - left.todayRequests;
      if (right.rangeRequests !== left.rangeRequests)
        return right.rangeRequests - left.rangeRequests;
      return memberName(left.user, left.userId).localeCompare(
        memberName(right.user, right.userId),
        "vi",
      );
    });
  }, [overview, users, userMap]);

  const resetMutation = useMutation({
    mutationFn: (member: AdminAssistantMember) =>
      assistantClient.adminResetUsage(member.userId),
    onSuccess: async () => {
      await client.invalidateQueries({
        predicate: (query) =>
          String(query.queryKey[0]).startsWith("assistant-admin"),
      });
      setResetting(null);
    },
  });

  const refreshAll = () => {
    void usersQuery.refetch();
    void overviewQuery.refetch();
    void client.invalidateQueries({
      queryKey: ["assistant-admin-sessions"],
    });
  };

  return (
    <>
      <PageHeader
        title="Trợ lý AI"
        description="Theo dõi số lượng chat, hạn mức sử dụng và toàn bộ lịch sử trò chuyện của các thành viên."
        actions={
          <button
            type="button"
            className="btn sm"
            onClick={refreshAll}
          >
            Làm mới
          </button>
        }
      />

      <div className="toolbar aa-toolbar">
        <Segmented<AdminTab>
          value={tab}
          onChange={(value) => setParam("tab", value, "usage")}
          items={[
            { value: "usage", label: "Sử dụng & hạn mức" },
            { value: "logs", label: "Lịch sử chat" },
          ]}
        />
        {tab === "usage" && (
          <div className="toolbar-filters">
            <span className="muted small">Khoảng thống kê</span>
            <Segmented<string>
              value={String(days)}
              onChange={(value) => setParam("days", value, "7")}
              items={OVERVIEW_DAY_OPTIONS.map((value) => ({
                value: String(value),
                label: value === 1 ? "Hôm nay" : `${value} ngày`,
              }))}
            />
          </div>
        )}
      </div>

      {tab === "usage" ? (
        <UsagePanel
          overview={overview}
          overviewLoading={overviewQuery.isPending || overviewQuery.isFetching}
          overviewError={overviewQuery.error}
          onRetryOverview={() => void overviewQuery.refetch()}
          rows={rows}
          onEditQuota={(member, user) => setEditing({ member, user })}
          onViewLogs={(memberId) => {
            const next = new URLSearchParams();
            next.set("tab", "logs");
            next.set("userId", memberId);
            setParams(next, { replace: true });
          }}
          onResetUsage={(member, user) => {
            resetMutation.reset();
            setResetting({ member, user });
          }}
        />
      ) : (
        <LogsPanel
          users={users}
          userMap={userMap}
          logDays={logDays}
          userId={userId}
          search={search}
          offset={offset}
          onChangeDays={(value) => setParam("logDays", String(value), "30")}
          onChangeUser={(value) => setParam("userId", value)}
          onChangeSearch={(value) => setParam("q", value)}
          onResetFilters={() => {
            const next = new URLSearchParams(params);
            next.delete("userId");
            next.delete("q");
            next.delete("logDays");
            next.delete("session");
            setParams(next, { replace: true });
            setOffset(0);
          }}
          onChangeOffset={setOffset}
          onOpenSession={(session) => setParam("session", session.id)}
        />
      )}

      {editing && overview && (
        <QuotaDialog
          member={editing.member}
          user={editing.user}
          defaults={overview.defaults}
          onClose={() => setEditing(null)}
        />
      )}
      {editing && !overview && (
        <QuotaDialog
          member={editing.member}
          user={editing.user}
          defaults={{ dailyRequestLimit: 0, dailyTokenLimit: 0 }}
          onClose={() => setEditing(null)}
        />
      )}
      {resetting && (
        <ConfirmDialog
          open
          title="Đặt lại lượt chat hôm nay"
          description={
            resetMutation.error
              ? `Không đặt lại được: ${
                  resetMutation.error instanceof Error
                    ? resetMutation.error.message
                    : "Lỗi không xác định"
                }`
              : `Đặt lại bộ đếm yêu cầu/token hôm nay của ${
                  resetting.user?.name || resetting.member.userId
                }? Hạn mức ngày mai và lịch sử hội thoại không thay đổi.`
          }
          confirmLabel="Đặt lại hôm nay"
          pending={resetMutation.isPending}
          onClose={() => setResetting(null)}
          onConfirm={() => resetMutation.mutate(resetting.member)}
        />
      )}

      {sessionId && (
        <SessionDialog
          sessionId={sessionId}
          userMap={userMap}
          onClose={() => setParam("session", "")}
        />
      )}
    </>
  );
}
