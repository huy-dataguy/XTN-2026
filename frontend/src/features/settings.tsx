import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../shared/api";
import type {
  KpiOverview,
  KpiPhase,
  OrderWeek,
  OrderWeekLog,
  OrderWeekLogSnapshot,
  Weekly,
} from "../shared/types";
import {
  Badge,
  ConfirmDialog,
  Dialog,
  ErrorNotice,
  Field,
  Icon,
  MutationStatus,
  PageControls,
  PageHeader,
  ReasonDialog,
  addDays,
  date,
  money,
  monday,
  orderStatus,
  useOffset,
  useWrite,
  weekRange,
} from "../shared/ui";

function normalizeWeek(value: string) {
  return monday(new Date(`${value}T00:00:00+07:00`));
}

const dayLabel = (value: string) =>
  new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(new Date(`${value}T00:00:00+07:00`));
const orderWeekRange = (week: Pick<OrderWeek, "startDate" | "endDate">) =>
  `${dayLabel(week.startDate)} – ${dayLabel(week.endDate)}`;
const orderWeekTitle = (weeks: OrderWeek[], periodId: string) => {
  const match = weeks.find((week) => week.startDate === periodId);
  return match
    ? `Tuần ${match.weekNumber} · ${orderWeekRange(match)}`
    : `Tuần ${periodId} · ${weekRange(periodId, periodId)}`;
};

function OrderWeekSettings() {
  const write = useWrite();
  const query = useQuery({
    queryKey: ["order-weeks"],
    queryFn: () => api<{ items: OrderWeek[] }>("/order-weeks"),
  });
  const [editing, setEditing] = useState<OrderWeek | "new" | null>(null);
  const [deleting, setDeleting] = useState<OrderWeek | null>(null);
  const [locking, setLocking] = useState<OrderWeek | null>(null);
  const [form, setForm] = useState({
    weekNumber: "",
    startDate: monday(),
    endDate: addDays(monday(), 6),
  });
  const weeks = query.data?.items || [];

  const openCreate = () => {
    const last = weeks[weeks.length - 1];
    const start = last ? addDays(last.endDate, 1) : monday();
    setForm({
      weekNumber: String((last?.weekNumber ?? 0) + 1),
      startDate: start,
      endDate: addDays(start, 6),
    });
    setEditing("new");
  };
  const openEdit = (week: OrderWeek) => {
    setForm({
      weekNumber: String(week.weekNumber),
      startDate: week.startDate,
      endDate: week.endDate,
    });
    setEditing(week);
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    const body = {
      weekNumber: Number(form.weekNumber),
      startDate: normalizeWeek(form.startDate),
      endDate: form.endDate,
    };
    write.mutate(
      editing === "new"
        ? { path: "/order-weeks", body }
        : {
            path: `/order-weeks/${editing.id}`,
            method: "PATCH",
            body: { ...body, version: editing.revision },
          },
      { onSuccess: () => setEditing(null) },
    );
  };

  return (
    <>
      <section className="panel">
        <div className="section-head">
          <div>
            <h2>Cấu hình thứ tự tuần</h2>
            <small>
              Đánh số tuần đặt hàng (thứ Hai–Chủ nhật). Thành viên chỉ thấy tuần
              đang mở gần nhất khi tạo đơn; mọi thống kê, KPI và thi đua nhóm
              theo tuần đặt này. Tuần đã qua tự động khóa, quản trị có thể mở
              lại tuần cũ để đặt hoặc sửa đơn; mọi lần khóa/mở và thay đổi đơn
              trong thời gian mở lại đều được ghi lịch sử.
            </small>
          </div>
          <Badge tone="blue">{weeks.length} tuần</Badge>
        </div>
        {query.isPending && <p className="loading">Đang tải cấu hình tuần…</p>}
        {query.error && (
          <ErrorNotice error={query.error} retry={() => void query.refetch()} />
        )}
        {query.data && !weeks.length && (
          <p className="muted">Chưa cấu hình tuần đặt hàng.</p>
        )}
        {weeks.length > 0 && (
          <div className="kpi-list">
            {weeks.map((week) => (
              <div className="kpi-row" key={week.id}>
                <div>
                  <strong>
                    Tuần {week.weekNumber}{" "}
                    <Badge
                      tone={
                        week.locked
                          ? "gray"
                          : week.reopened
                            ? "amber"
                            : "green"
                      }
                    >
                      {week.reopened
                        ? "Đã mở lại"
                        : week.autoLocked
                          ? "Tự động khóa"
                          : week.locked
                            ? "Đã khóa"
                            : "Đang mở"}
                    </Badge>
                  </strong>
                  <small>
                    {orderWeekRange(week)} · phiên bản {week.revision}
                    {week.reopened && week.reopenReason
                      ? ` · Mở lại: ${week.reopenReason}`
                      : week.autoLocked
                        ? " · Tuần đã kết thúc, tự động khóa"
                        : week.locked && week.lockReason
                          ? ` · ${week.lockReason}`
                          : ""}
                  </small>
                </div>
                <div className="actions">
                  <button
                    type="button"
                    className="btn sm"
                    onClick={() => openEdit(week)}
                  >
                    Sửa
                  </button>
                  <button
                    type="button"
                    className={`btn sm ${week.locked ? "ghost" : "primary"}`}
                    onClick={() => setLocking(week)}
                  >
                    {week.locked
                      ? week.autoLocked
                        ? "Mở lại"
                        : "Mở khóa"
                      : "Khóa tuần"}
                  </button>
                  <button
                    type="button"
                    className="btn sm ghost danger-text"
                    onClick={() => setDeleting(week)}
                  >
                    Xóa
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        <div className="actions">
          <button type="button" className="btn primary" onClick={openCreate}>
            <Icon name="plus" size={16} /> Thêm tuần
          </button>
        </div>
        <MutationStatus pending={write.isPending} error={write.error} />
        {editing && (
          <Dialog
            open
            onClose={() => setEditing(null)}
            title={
              editing === "new" ? "Thêm tuần đặt hàng" : "Sửa tuần đặt hàng"
            }
            footer={
              <>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setEditing(null)}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  form="order-week-form"
                  className="btn primary"
                  disabled={
                    write.isPending ||
                    !form.weekNumber ||
                    !form.startDate ||
                    !form.endDate
                  }
                >
                  Lưu
                </button>
              </>
            }
          >
            <form id="order-week-form" onSubmit={save}>
              <div className="form-grid">
                <Field label="Số thứ tự tuần">
                  <input
                    type="number"
                    min="1"
                    max="999"
                    step="1"
                    required
                    value={form.weekNumber}
                    onChange={(event) =>
                      setForm({ ...form, weekNumber: event.target.value })
                    }
                  />
                </Field>
                <Field label="Từ ngày (thứ Hai)">
                  <input
                    type="date"
                    required
                    value={form.startDate}
                    onChange={(event) => {
                      const value = normalizeWeek(event.target.value);
                      setForm({
                        ...form,
                        startDate: value,
                        endDate: addDays(value, 6),
                      });
                    }}
                  />
                </Field>
                <Field label="Đến ngày (Chủ nhật)">
                  <input
                    type="date"
                    required
                    readOnly
                    value={form.endDate}
                  />
                </Field>
              </div>
              <p className="fine-print">
                Mỗi tuần gồm đúng 7 ngày từ thứ Hai đến Chủ nhật. Số thứ tự
                tuần tăng dần theo ngày bắt đầu. Tuần đã có đơn không thể xóa
                nhưng có thể sửa; đơn cũ giữ nguyên tuần đã chọn.
              </p>
            </form>
          </Dialog>
        )}
        <ConfirmDialog
          open={!!deleting}
          title="Xóa tuần đặt hàng?"
          description={
            deleting
              ? `Tuần ${deleting.weekNumber} (${orderWeekRange(deleting)}) sẽ bị xóa khỏi cấu hình. Chỉ xóa được khi chưa có đơn nào chọn tuần này.`
              : ""
          }
          confirmLabel="Xóa tuần"
          danger
          pending={write.isPending}
          onClose={() => setDeleting(null)}
          onConfirm={() => {
            if (!deleting) return;
            write.mutate(
              {
                path: `/order-weeks/${deleting.id}`,
                method: "DELETE",
                body: { version: deleting.revision },
              },
              { onSuccess: () => setDeleting(null) },
            );
          }}
        />
        <ReasonDialog
          key={locking?.id || "lock-week"}
          open={!!locking}
          title={
            locking?.locked
              ? locking.autoLocked
                ? "Mở lại tuần đã kết thúc?"
                : "Mở khóa tuần?"
              : "Khóa tuần đặt hàng?"
          }
          label={
            locking?.locked
              ? "Lý do mở khóa / mở lại tuần"
              : "Lý do khóa tuần"
          }
          confirmLabel={
            locking?.locked
              ? locking.autoLocked
                ? "Mở lại tuần"
                : "Mở khóa"
              : "Khóa tuần"
          }
          pending={write.isPending}
          onClose={() => setLocking(null)}
          onSubmit={(reason) => {
            if (!locking) return;
            write.mutate(
              {
                path: `/order-weeks/${locking.id}/lock`,
                method: "POST",
                body: {
                  locked: !locking.locked,
                  version: locking.revision,
                  reason,
                },
              },
              { onSuccess: () => setLocking(null) },
            );
          }}
        />
      </section>
      <OrderWeekLogsPanel weeks={weeks} />
    </>
  );
}

const weekLogActionLabels: Record<OrderWeekLog["action"], string> = {
  LOCK: "Khóa tuần",
  UNLOCK: "Mở khóa / mở lại",
  ORDER_CREATE: "Tạo đơn",
  ORDER_AMEND: "Sửa đơn",
  ORDER_STATUS: "Đổi trạng thái đơn",
  ORDER_PACK: "Đóng gói",
  ORDER_RECEIVE: "Xác nhận nhận hàng",
  ORDER_RECEIPT_ADJUST: "Sửa xác nhận",
  ORDER_SHORT_CLOSE: "Chốt nhận thiếu",
  ORDER_RECEIPT_VOID: "Hoàn tác đợt nhận",
  ORDER_ARCHIVE: "Ẩn đơn",
  ORDER_RESTORE: "Khôi phục đơn",
};
const weekLogActionTones: Record<
  OrderWeekLog["action"],
  "gray" | "green" | "amber" | "blue" | "red"
> = {
  LOCK: "gray",
  UNLOCK: "amber",
  ORDER_CREATE: "green",
  ORDER_AMEND: "blue",
  ORDER_STATUS: "blue",
  ORDER_PACK: "blue",
  ORDER_RECEIVE: "green",
  ORDER_RECEIPT_ADJUST: "amber",
  ORDER_SHORT_CLOSE: "amber",
  ORDER_RECEIPT_VOID: "red",
  ORDER_ARCHIVE: "red",
  ORDER_RESTORE: "green",
};
function statusLabel(snapshot: OrderWeekLogSnapshot | null) {
  if (!snapshot?.status) return "—";
  return orderStatus[snapshot.status]?.label || snapshot.status;
}
function itemChanges(
  before: OrderWeekLogSnapshot | null,
  after: OrderWeekLogSnapshot | null,
) {
  const beforeItems = new Map(
    (before?.items || []).map((item) => [item.productId, item]),
  );
  const afterItems = new Map(
    (after?.items || []).map((item) => [item.productId, item]),
  );
  const ids = new Set([...beforeItems.keys(), ...afterItems.keys()]);
  const rows: string[] = [];
  for (const id of ids) {
    const prev = beforeItems.get(id);
    const next = afterItems.get(id);
    const prevQty = prev?.quantity || 0;
    const nextQty = next?.quantity || 0;
    const prevReceived = prev?.receivedQuantity || 0;
    const nextReceived = next?.receivedQuantity || 0;
    if (prevQty === nextQty && prevReceived === nextReceived) continue;
    const name = next?.productName || prev?.productName || "Sản phẩm";
    rows.push(
      `${name}: đặt ${prevQty} → ${nextQty}, thực nhận ${prevReceived} → ${nextReceived}`,
    );
  }
  const beforeGifts = new Map(
    (before?.gifts || []).map((gift) => [gift.giftName, gift.quantity]),
  );
  const afterGifts = new Map(
    (after?.gifts || []).map((gift) => [gift.giftName, gift.quantity]),
  );
  const giftNames = new Set([...beforeGifts.keys(), ...afterGifts.keys()]);
  for (const name of giftNames) {
    const prev = beforeGifts.get(name) || 0;
    const next = afterGifts.get(name) || 0;
    if (prev !== next) rows.push(`Quà ${name}: ${prev} → ${next}`);
  }
  return rows;
}
function OrderWeekLogsPanel({ weeks }: { weeks: OrderWeek[] }) {
  const [offset, setOffset] = useOffset();
  const [weekFilter, setWeekFilter] = useState("ALL");
  const query = useQuery({
    queryKey: ["order-week-logs", weekFilter, offset],
    queryFn: () =>
      api<{
        items: OrderWeekLog[];
        total: number;
        hasMore: boolean;
        offset: number;
        limit: number;
      }>(
        `/order-weeks/logs?limit=50&offset=${offset}${
          weekFilter === "ALL" ? "" : `&weekId=${weekFilter}`
        }`,
      ),
  });
  const data = query.data;
  return (
    <>
      <section className="panel">
        <div className="section-head">
          <div>
            <h2>Lịch sử khóa/mở tuần &amp; thay đổi</h2>
            <small>
              Ghi lại ai khóa, ai mở tuần và mọi thay đổi đơn hàng (đặc biệt
              trong thời gian tuần được mở lại); chỉ quản trị xem được.
            </small>
          </div>
          {data && <Badge tone="blue">{data.total} bản ghi</Badge>}
        </div>
        {weeks.length > 0 && (
          <div className="toolbar-filters">
            <select
              className="toolbar-select"
              aria-label="Lọc lịch sử theo tuần"
              value={weekFilter}
              onChange={(event) => {
                setOffset(0);
                setWeekFilter(event.target.value);
              }}
            >
              <option value="ALL">Tất cả tuần</option>
              {weeks.map((week) => (
                <option key={week.id} value={week.id}>
                  Tuần {week.weekNumber} ({orderWeekRange(week)})
                </option>
              ))}
            </select>
          </div>
        )}
        {query.error && (
          <ErrorNotice error={query.error} retry={() => void query.refetch()} />
        )}
        {query.isPending && <p className="loading">Đang tải lịch sử tuần…</p>}
        {data && !data.items.length && (
          <p className="muted">Chưa có lịch sử khóa/mở tuần.</p>
        )}
      </section>
      <div className="card-list">
        {data?.items.map((log) => {
          const isLockAction = log.action === "LOCK" || log.action === "UNLOCK";
          const changes = isLockAction ? [] : itemChanges(log.before, log.after);
          const beforeAmount = log.before?.totalAmount;
          const afterAmount = log.after?.totalAmount;
          return (
            <article className="order-card" key={log.id}>
              <div className="order-top">
                <div>
                  <Badge tone={weekLogActionTones[log.action] || "gray"}>
                    {weekLogActionLabels[log.action] || log.action}
                  </Badge>
                  <span className="period-chip">
                    Tuần {log.weekNumber} ·{" "}
                    {dayLabel(log.weekStart)} – {dayLabel(log.weekEnd)}
                  </span>
                </div>
                <span className="order-date">{date(log.createdAt)}</span>
              </div>
              <div className="order-main">
                <div>
                  <h2>
                    {isLockAction
                      ? log.actorName || "Không rõ"
                      : log.memberName || "Khách đã xóa"}
                  </h2>
                  <p>
                    Người thực hiện:{" "}
                    <strong>{log.actorName || "Không rõ"}</strong>
                    {log.reason ? ` · Lý do: ${log.reason}` : ""}
                  </p>
                </div>
                {!isLockAction && (
                  <span>
                    {statusLabel(log.before)} → {statusLabel(log.after)}
                  </span>
                )}
              </div>
              {!isLockAction && (
                <div className="line-list">
                  {(beforeAmount !== undefined ||
                    afterAmount !== undefined) && (
                    <div className="line-row">
                      <span>
                        <strong>Giá trị đơn</strong>
                        <small>
                          Phiên bản {log.before?.version ?? "—"} →{" "}
                          {log.after?.version ?? "—"}
                        </small>
                      </span>
                      <span>
                        {money(beforeAmount ?? 0)} → {money(afterAmount ?? 0)}
                      </span>
                    </div>
                  )}
                  {changes.map((change) => (
                    <div className="line-row" key={change}>
                      <span>
                        <strong>{change}</strong>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </article>
          );
        })}
      </div>
      {data && (
        <PageControls
          offset={offset}
          hasMore={data.hasMore}
          onChange={setOffset}
        />
      )}
    </>
  );
}

function KpiSettings({ week, weeks }: { week: string; weeks: OrderWeek[] }) {
  const write = useWrite();
  const query = useQuery({
    queryKey: ["kpi", week, week],
    queryFn: () => api<KpiOverview>(`/kpi?from=${week}&to=${week}`),
  });
  const [editing, setEditing] = useState<KpiPhase | "new" | null>(null);
  const [form, setForm] = useState({
    start: week,
    end: week,
    amount: "",
    reason: "",
  });

  const openCreate = () => {
    setForm({ start: week, end: week, amount: "", reason: "" });
    setEditing("new");
  };
  const openEdit = (phase: KpiPhase) => {
    setForm({
      start: phase.startPeriod,
      end: phase.endPeriod,
      amount: String(phase.weeklyTarget),
      reason: "",
    });
    setEditing(phase);
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    const body = {
      startPeriod: monday(new Date(form.start)),
      endPeriod: monday(new Date(form.end)),
      weeklyTarget: Number(form.amount),
      reason: form.reason,
    };
    write.mutate(
      editing === "new"
        ? { path: "/kpi/phases", body }
        : {
            path: `/kpi/phases/${editing.id}`,
            method: "PATCH",
            body: { ...body, version: editing.revision },
          },
      { onSuccess: () => setEditing(null) },
    );
  };

  const activePhase = query.data?.phases.find(
    (phase) => phase.startPeriod <= week && phase.endPeriod >= week,
  );
  const frozen = query.data?.weeks.find((item) => item.periodId === week);

  return (
    <section className="panel kpi-panel">
      <div className="section-head">
        <div>
          <h2>Cấu hình KPI doanh thu</h2>
          <small>{orderWeekTitle(weeks, week)}</small>
        </div>
        {activePhase && (
          <Badge tone="blue">{money(activePhase.weeklyTarget)} / tuần</Badge>
        )}
      </div>
      {query.isPending && <p className="loading">Đang tải KPI…</p>}
      {query.error && (
        <ErrorNotice error={query.error} retry={() => void query.refetch()} />
      )}
      {query.data && !activePhase && (
        <p className="muted">
          Tuần này chưa có KPI chung; thành viên chỉ có KPI nếu được đặt mục
          tiêu riêng.
        </p>
      )}
      {query.data &&
        (query.data.phases.length ? (
          <div className="kpi-list">
            {query.data.phases.map((phase) => (
              <div className="kpi-row" key={phase.id}>
                <div>
                  <strong>{money(phase.weeklyTarget)} / tuần</strong>
                  <small>
                    {weekRange(phase.startPeriod, phase.endPeriod)} ·{" "}
                    {phase.reason} · phiên bản {phase.revision}
                    {phase.startPeriod <= week && phase.endPeriod >= week
                      ? " · đang áp dụng"
                      : ""}
                  </small>
                </div>
                <button
                  type="button"
                  className="btn sm"
                  onClick={() => openEdit(phase)}
                >
                  Sửa
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted">Chưa cấu hình KPI cho giai đoạn này.</p>
        ))}
      {frozen && (
        <p className="fine-print">
          KPI đã chốt cho tuần {week}: {money(frozen.weeklyTarget)} / tuần. Tuần
          đã chốt giữ nguyên KPI cũ.
        </p>
      )}
      <div className="actions">
        <button type="button" className="btn primary" onClick={openCreate}>
          <Icon name="plus" size={16} /> Thêm KPI giai đoạn
        </button>
      </div>
      <MutationStatus pending={write.isPending} error={write.error} />
      {editing && (
        <Dialog
          open
          onClose={() => setEditing(null)}
          title={
            editing === "new"
              ? "Cấu hình KPI doanh thu"
              : "Cập nhật KPI doanh thu"
          }
          footer={
            <>
              <button
                type="button"
                className="btn"
                onClick={() => setEditing(null)}
              >
                Hủy
              </button>
              <button
                type="submit"
                form="kpi-form"
                className="btn primary"
                disabled={write.isPending || !form.reason || !form.amount}
              >
                Lưu
              </button>
            </>
          }
        >
          <form id="kpi-form" onSubmit={save}>
            <div className="form-grid">
              <Field label="Từ tuần">
                <input
                  type="date"
                  required
                  value={form.start}
                  onChange={(event) =>
                    setForm({ ...form, start: event.target.value })
                  }
                />
              </Field>
              <Field label="Đến tuần">
                <input
                  type="date"
                  required
                  value={form.end}
                  onChange={(event) =>
                    setForm({ ...form, end: event.target.value })
                  }
                />
              </Field>
              <Field label="KPI mỗi tuần (đ)">
                <input
                  type="number"
                  min="0"
                  step="1"
                  required
                  value={form.amount}
                  onChange={(event) =>
                    setForm({ ...form, amount: event.target.value })
                  }
                />
              </Field>
              <Field label="Lý do">
                <input
                  required
                  value={form.reason}
                  onChange={(event) =>
                    setForm({ ...form, reason: event.target.value })
                  }
                />
              </Field>
            </div>
            <p className="fine-print">
              KPI áp dụng chung cho mọi thành viên trong khoảng tuần đã chọn.
              Tuần đã chốt giữ nguyên KPI cũ; thay đổi chỉ áp dụng cho tuần chưa
              chốt. Có thể đặt KPI riêng cho từng thành viên ở trang Đội ngũ.
              Theo dõi thành viên chưa đạt KPI theo đơn ở trang Đơn hàng →
              Thống kê đặt hàng.
            </p>
          </form>
        </Dialog>
      )}
    </section>
  );
}

export default function Settings() {
  const [week, setWeek] = useState(monday());
  const weeksQuery = useQuery({
    queryKey: ["order-weeks"],
    queryFn: () => api<{ items: OrderWeek[] }>("/order-weeks"),
  });
  const orderWeeks = weeksQuery.data?.items || [];
  const [periodAction, setPeriodAction] = useState<"close" | "reopen" | null>(
    null,
  );
  const write = useWrite();
  const weekQuery = useQuery({
    queryKey: ["weekly", week, week, "settings"],
    queryFn: () =>
      api<Weekly>(`/analytics/weekly?from=${week}&to=${week}&limit=200`),
  });

  const rows = weekQuery.data?.rows || [];
  const loaded = !!weekQuery.data;
  const totalMembers = weekQuery.data?.pagination.total ?? rows.length;
  const savedPeriod = write.data as
    | { id?: string; status?: string }
    | undefined;
  const periodStatus =
    savedPeriod?.id === week && savedPeriod.status
      ? savedPeriod.status
      : rows[0]?.periodStatus || "OPEN";
  const closed = periodStatus === "CLOSED";
  const finished = week < monday();
  const canClose = loaded && !closed && finished;
  const closeHint = closed
    ? "Kỳ đang khóa KPI. Doanh thu vẫn tự cộng khi đơn được giao; mở lại chỉ khi cần đổi cấu hình KPI."
    : !finished
      ? "Tuần chưa kết thúc; chỉ khóa được sau khi tuần kết thúc."
      : "Khóa kỳ để chốt KPI tuần. Doanh thu vẫn cập nhật tự động khi đơn được xác nhận giao.";

  const changeWeek = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
    setWeek(normalizeWeek(value));
  };

  return (
    <>
      <PageHeader
        title="Cấu hình"
        description="Quản lý thứ tự tuần đặt hàng, kỳ tuần và KPI doanh thu dùng chung cho toàn đội."
        actions={
          <div className="week-picker">
            <button
              type="button"
              className="icon-btn"
              onClick={() => setWeek(addDays(week, -7))}
              aria-label="Tuần trước"
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <path d="m15 18-6-6 6-6" />
              </svg>
            </button>
            <input
              type="date"
              aria-label="Chọn tuần"
              value={week}
              onChange={(event) => changeWeek(event.target.value)}
            />
            <button
              type="button"
              className="icon-btn"
              onClick={() => setWeek(addDays(week, 7))}
              aria-label="Tuần sau"
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <path d="m9 18 6-6-6-6" />
              </svg>
            </button>
            {week !== monday() && (
              <button
                type="button"
                className="btn sm"
                onClick={() => setWeek(monday())}
              >
                Tuần này
              </button>
            )}
          </div>
        }
      />

      <OrderWeekSettings />

      <section className="panel">
        <div className="section-head">
          <div>
            <h2>Quản lý kỳ</h2>
            <small>{orderWeekTitle(orderWeeks, week)}</small>
          </div>
          <Badge tone={closed ? "gray" : "green"}>
            {closed ? "Đã khóa" : "Đang mở"}
          </Badge>
        </div>
        <p className="muted">
          Khóa tuần để chốt KPI. Doanh thu tự động lấy từ đơn đã duyệt và giao
          thành công, kể cả đơn xác nhận muộn vẫn về đúng tuần duyệt.
        </p>
        {weekQuery.isPending && (
          <p className="loading">Đang tải trạng thái kỳ…</p>
        )}
        {weekQuery.error && (
          <ErrorNotice
            error={weekQuery.error}
            retry={() => void weekQuery.refetch()}
          />
        )}
        {loaded && (
          <div className="week-metrics">
            <span>
              <strong>{totalMembers}</strong> thành viên trong tuần
            </span>
          </div>
        )}
        <p className="fine-print">{closeHint}</p>
        <div className="actions">
          <button
            type="button"
            className="btn primary"
            disabled={!canClose || write.isPending}
            onClick={() => setPeriodAction("close")}
          >
            Khóa kỳ
          </button>
          <button
            type="button"
            className="btn ghost"
            disabled={!loaded || !closed || write.isPending}
            onClick={() => setPeriodAction("reopen")}
          >
            Mở lại kỳ
          </button>
        </div>
        <MutationStatus pending={write.isPending} error={write.error} />
        <ReasonDialog
          key={periodAction || "closed"}
          open={periodAction !== null}
          title={periodAction === "close" ? "Khóa kỳ" : "Mở lại kỳ"}
          label="Lý do"
          confirmLabel={periodAction === "close" ? "Khóa kỳ" : "Mở lại"}
          pending={write.isPending}
          onClose={() => setPeriodAction(null)}
          onSubmit={(reason) => {
            if (!periodAction) return;
            write.mutate(
              {
                path: `/periods/${periodAction}`,
                body: { periodId: week, reason },
              },
              { onSuccess: () => setPeriodAction(null) },
            );
          }}
        />
      </section>

      <KpiSettings week={week} weeks={orderWeeks} />
    </>
  );
}
