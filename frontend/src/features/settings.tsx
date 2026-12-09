import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../shared/api";
import type { KpiOverview, KpiPhase, Weekly } from "../shared/types";
import {
  Badge,
  Dialog,
  ErrorNotice,
  Field,
  Icon,
  MutationStatus,
  PageHeader,
  ReasonDialog,
  addDays,
  date,
  money,
  monday,
  today,
  useWrite,
  weekRange,
} from "../shared/ui";

function normalizeWeek(value: string) {
  return monday(new Date(`${value}T00:00:00+07:00`));
}

function KpiSettings({ week }: { week: string }) {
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
          <small>
            Tuần {week} · {weekRange(week, week)}
          </small>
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
  const incompleteRows = weekQuery.data?.totals.incompleteRows ?? 0;
  const completeMembers = Math.max(0, totalMembers - incompleteRows);
  const savedPeriod = write.data as
    | { id?: string; status?: string }
    | undefined;
  const periodStatus =
    savedPeriod?.id === week && savedPeriod.status
      ? savedPeriod.status
      : rows[0]?.periodStatus || "OPEN";
  const closed = periodStatus === "CLOSED";
  const extensionUntil = rows.reduce<string | null>((latest, row) => {
    if (!row.hasExtension) return latest;
    return !latest || row.deadlineAt > latest ? row.deadlineAt : latest;
  }, null);
  const extensionActive = extensionUntil
    ? extensionUntil.slice(0, 10) >= today()
    : false;
  const finished = week < monday();
  const canClose =
    loaded &&
    !closed &&
    finished &&
    !extensionActive &&
    incompleteRows === 0;
  const closeHint = closed
    ? "Kỳ đang khóa. Mở lại chỉ khi cần sửa dữ liệu; thao tác được ghi audit."
    : !finished
      ? "Tuần chưa kết thúc; chỉ khóa được sau khi tuần kết thúc."
      : !totalMembers
        ? "Không có thành viên cần chốt trong tuần; vẫn có thể khóa kỳ."
        : extensionActive
          ? `Còn thời hạn gia hạn đến ${date(extensionUntil!)}.`
          : incompleteRows > 0
            ? `Còn ${incompleteRows} lượt chưa chốt tuần (gồm báo cáo chờ duyệt).`
            : "Mọi thành viên đã chốt và hết hạn gia hạn; có thể khóa kỳ.";

  const changeWeek = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
    setWeek(normalizeWeek(value));
  };

  return (
    <>
      <PageHeader
        title="Cấu hình"
        description="Quản lý kỳ tuần và KPI doanh thu dùng chung cho toàn đội."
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

      <section className="panel">
        <div className="section-head">
          <div>
            <h2>Quản lý kỳ</h2>
            <small>
              Tuần {week} · {weekRange(week, week)}
            </small>
          </div>
          <Badge tone={closed ? "gray" : "green"}>
            {closed ? "Đã khóa" : "Đang mở"}
          </Badge>
        </div>
        <p className="muted">
          Khóa tuần khi mọi thành viên đã chốt và hết hạn gia hạn. Mở lại kỳ đã
          khóa chỉ để sửa dữ liệu; mọi thao tác đều ghi audit.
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
              <strong>
                {completeMembers}/{totalMembers}
              </strong>{" "}
              thành viên đã chốt
            </span>
            {incompleteRows > 0 && (
              <span>
                <strong>{incompleteRows}</strong> lượt chưa chốt
              </span>
            )}
            {extensionActive && (
              <span>
                <strong>Gia hạn</strong> đến {date(extensionUntil!)}
              </span>
            )}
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

      <KpiSettings week={week} />
    </>
  );
}
