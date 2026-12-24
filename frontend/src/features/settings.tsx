import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../shared/api";
import type {
  FeatureSettings,
  KpiOverview,
  KpiPhase,
  OrderWeek,
  Weekly,
} from "../shared/types";
import { isWinterSeason } from "../shared/winter";
import {
  Badge,
  ConfirmDialog,
  Dialog,
  ErrorNotice,
  Field,
  Icon,
  MutationStatus,
  PageHeader,
  ReasonDialog,
  addDays,
  money,
  monday,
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
              được theo dõi tại trang Nhật ký.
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
    </>
  );
}

function FeatureToggleSettings() {
  const write = useWrite();
  const query = useQuery({
    queryKey: ["settings-features"],
    queryFn: () => api<FeatureSettings>("/settings/features"),
  });
  const noel = query.data?.noel;
  const inSeason = isWinterSeason();
  const toggleNoel = () => {
    if (!noel || write.isPending) return;
    write.mutate({
      path: "/settings/noel",
      method: "PUT",
      body: { enabled: !noel.enabled, version: noel.revision },
    });
  };

  return (
    <section className="panel">
      <div className="section-head">
        <div>
          <h2>Hiệu ứng Giáng sinh (Noel)</h2>
          <small>
            Bật/tắt tuyết rơi và dây đèn trang trí nền dùng chung cho toàn bộ
            giao diện.
          </small>
        </div>
        {noel && (
          <Badge tone={noel.enabled ? "green" : "gray"}>
            {noel.enabled ? "Đang bật" : "Đang tắt"}
          </Badge>
        )}
      </div>
      {query.isPending && (
        <p className="loading">Đang tải cấu hình tính năng…</p>
      )}
      {query.error && (
        <ErrorNotice error={query.error} retry={() => void query.refetch()} />
      )}
      {noel && (
        <>
          <div className="kpi-row">
            <div>
              <strong>Bật hiệu ứng Noel</strong>
              <small>
                {noel.enabled ? "Đang hiển thị hiệu ứng." : "Đã tắt hiệu ứng."}
                {inSeason
                  ? ""
                  : " Ngoài mùa Giáng sinh (tháng 12 – 5/1), hiệu ứng tự ẩn."}
                {noel.updatedBy ? ` Cập nhật bởi ${noel.updatedBy}.` : ""}
              </small>
            </div>
            <button
              type="button"
              className={`btn sm ${noel.enabled ? "ghost" : "primary"}`}
              aria-pressed={noel.enabled}
              disabled={write.isPending}
              onClick={toggleNoel}
            >
              {noel.enabled ? "Tắt hiệu ứng" : "Bật hiệu ứng"}
            </button>
          </div>
          <p className="fine-print">
            Khi bật, hiệu ứng chỉ hiển thị trong mùa Giáng sinh (tháng 12 đến
            5/1) và tự tắt với tài khoản bật giảm chuyển động. Tắt để ẩn hoàn
            toàn với mọi tài khoản.
          </p>
          <MutationStatus pending={write.isPending} error={write.error} />
        </>
      )}
    </section>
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
        description="Quản lý thứ tự tuần đặt hàng, kỳ tuần, KPI doanh thu và hiệu ứng giao diện dùng chung cho toàn đội."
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

      <FeatureToggleSettings />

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
