import { useMemo, useState, type FormEvent } from "react";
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
import type { AdminAssistantMember } from "../assistant/types";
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

const OVERVIEW_DAY_OPTIONS = [1, 7, 30];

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

export default function AssistantAdmin() {
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const rawDays = Number(params.get("days"));
  const days = OVERVIEW_DAY_OPTIONS.includes(rawDays) ? rawDays : 7;
  const [editing, setEditing] = useState<{
    member: AdminAssistantMember;
    user?: User;
  } | null>(null);
  const [resetting, setResetting] = useState<{
    member: AdminAssistantMember;
    user?: User;
  } | null>(null);

  const setDays = (value: number) => {
    const next = new URLSearchParams(params);
    if (value === 7) next.delete("days");
    else next.set("days", String(value));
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
  };

  const defaults = overview?.defaults;
  const totals = overview?.totals;

  return (
    <>
      <PageHeader
        title="Trợ lý AI"
        description="Theo dõi số lượng chat và quản lý hạn mức sử dụng của các thành viên."
        actions={
          <button
            type="button"
            className="btn sm"
            onClick={refreshAll}
            disabled={overviewQuery.isFetching}
          >
            Làm mới
          </button>
        }
      />

      <div className="toolbar aa-toolbar">
        <div className="toolbar-filters aa-range-filter">
          <span className="muted small">Khoảng thống kê</span>
          <Segmented<string>
            value={String(days)}
            onChange={(value) => setDays(Number(value))}
            items={OVERVIEW_DAY_OPTIONS.map((value) => ({
              value: String(value),
              label: value === 1 ? "Hôm nay" : `${value} ngày`,
            }))}
          />
        </div>
      </div>

      {overviewQuery.error && (
        <ErrorNotice
          error={overviewQuery.error}
          retry={() => void overviewQuery.refetch()}
        />
      )}
      {overviewQuery.isPending && !overview && (
        <p className="loading">Đang tải thống kê sử dụng trợ lý…</p>
      )}

      {overview && totals && defaults && (
        <>
          <div className="stat-grid">
            <StatCard
              label="Yêu cầu hôm nay"
              value={compactNumber(totals.todayRequests)}
              hint={`${compactNumber(totals.todayTokens)} token đã dùng`}
              icon="chat"
              tone="green"
            />
            <StatCard
              label={`Yêu cầu ${overview.days} ngày`}
              value={compactNumber(totals.rangeRequests)}
              hint={`${compactNumber(totals.rangeTokens)} token`}
              icon="tasks"
              tone="blue"
            />
            <StatCard
              label="Phiên chat"
              value={totals.sessions.toLocaleString("vi-VN")}
              hint={`${totals.messages.toLocaleString("vi-VN")} tin nhắn đã lưu`}
              icon="orders"
              tone="amber"
            />
            <StatCard
              label={`Hoạt động ${overview.days} ngày`}
              value={totals.activeUsers.toLocaleString("vi-VN")}
              hint={`${totals.rangeBlocked} yêu cầu bị chặn phạm vi`}
              icon="team"
              tone="gray"
            />
          </div>

          <section className="panel">
            <div className="section-head">
              <div>
                <h2>Sử dụng &amp; hạn mức theo thành viên</h2>
                <small>
                  Mặc định:{" "}
                  {defaults.dailyRequestLimit.toLocaleString("vi-VN")} yêu
                  cầu/ngày · {compactNumber(defaults.dailyTokenLimit)}{" "}
                  token/ngày · {defaults.rateLimitPerMinute} yêu cầu/phút. Có
                  thể đặt hạn mức riêng cho từng người.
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
                                  : member.userId
                                      .slice(0, 2)
                                      .toUpperCase()}
                              </span>
                              <div>
                                <strong>
                                  {memberName(user, member.userId)}
                                </strong>
                                <small>
                                  {user
                                    ? `@${user.username}${
                                        user.group ? ` · ${user.group}` : ""
                                      }`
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
                                  {member.todayRequests.toLocaleString("vi-VN")}
                                  /{member.requestLimit.toLocaleString("vi-VN")}
                                </strong>
                                {exhausted && (
                                  <Badge tone="red">Hết hạn mức</Badge>
                                )}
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
                              <div
                                className="aa-meter thin"
                                aria-hidden="true"
                              >
                                <i
                                  className={tokenPercent >= 100 ? "over" : ""}
                                  style={{ width: `${tokenPercent}%` }}
                                />
                              </div>
                            </div>
                          </td>
                          <td>
                            <strong>
                              {member.rangeRequests.toLocaleString("vi-VN")}{" "}
                              yêu cầu
                            </strong>
                            <small className="aa-subline">
                              {compactNumber(member.rangeTokens)} token ·{" "}
                              {member.rangeBlocked} bị chặn ·{" "}
                              {member.sessions} phiên · {member.messages} tin
                              nhắn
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
                                onClick={() =>
                                  setEditing({ member, user })
                                }
                              >
                                Sửa hạn mức
                              </button>
                              {(member.todayRequests > 0 ||
                                member.todayTokens > 0 ||
                                member.todayBlocked > 0) && (
                                <button
                                  type="button"
                                  className="btn sm ghost"
                                  onClick={() => {
                                    resetMutation.reset();
                                    setResetting({ member, user });
                                  }}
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
      )}

      {editing && (
        <QuotaDialog
          member={editing.member}
          user={editing.user}
          defaults={defaults || { dailyRequestLimit: 0, dailyTokenLimit: 0 }}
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
    </>
  );
}
