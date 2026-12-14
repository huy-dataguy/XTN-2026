import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../shared/api";
import type {
  Group,
  Order,
  OrderStatKpiCheck,
  OrderStatistics,
  Page,
  Product,
  Receipt,
  User,
} from "../shared/types";
import {
  Badge,
  ConfirmDialog,
  Dialog,
  EmptyState,
  ErrorNotice,
  Field,
  Icon,
  MutationStatus,
  PageControls,
  Segmented,
  StatCard,
  addDays,
  date,
  effective,
  money,
  monday,
  nowLocal,
  orderStatus,
  shortDate,
  today,
  useOffset,
  useWrite,
  weekRange,
} from "../shared/ui";

const fetchProducts = () => api<Page<Product>>("/products?limit=200");

// Đơn của một tuần mở từ thứ Bảy trước tuần (2 ngày trước thứ Hai)
// và đóng cuối thứ Sáu, nên Chủ nhật thuộc tuần kế tiếp.
const orderWeekKey = (value: string) =>
  monday(new Date(`${addDays(value, 2)}T00:00:00Z`));
const orderWeek = () =>
  new Date(`${today()}T00:00:00Z`).getUTCDay() === 0
    ? addDays(today(), 1)
    : monday();
const orderWindow = () => ({
  from: addDays(orderWeek(), -2),
  to: addDays(orderWeek(), 4),
});
const rangeLabel = (from: string, to: string) =>
  `${shortDate(`${from}T00:00:00+07:00`)} – ${shortDate(
    `${to}T00:00:00+07:00`,
  )}`;

type OrderStageView = "pending" | "preparing" | "delivering";
type OrderStatsView =
  | "received"
  | "missing"
  | "kpi"
  | "summary"
  | "unreceived";
type OrdersView = OrderStageView | Exclude<OrderStatsView, "unreceived">;
const isStageView = (value: OrdersView): value is OrderStageView =>
  value === "pending" || value === "preparing" || value === "delivering";
const stageLabels: Record<OrderStageView, string> = {
  pending: "chưa duyệt",
  preparing: "đang chuẩn bị hàng",
  delivering: "đang giao",
};

export default function Orders({ user }: { user: User }) {
  const [offset, setOffset] = useOffset();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Order | null>(null);
  const [receivingId, setReceivingId] = useState<string | null>(null);
  const [correctingId, setCorrectingId] = useState<string | null>(null);
  const [canceling, setCanceling] = useState<Order | null>(null);
  const [deleting, setDeleting] = useState<Order | null>(null);
  const [view, setView] = useState<OrdersView>("pending");
  const [filterOpen, setFilterOpen] = useState(false);
  const [weekRangeFilter, setWeekRangeFilter] = useState<{
    from: string;
    to: string;
  } | null>(() => (user.role === "ADMIN" ? orderWindow() : null));
  const isAdmin = user.role === "ADMIN";
  const stage = isAdmin && isStageView(view) ? view : undefined;
  const [orderSearch, setOrderSearch] = useState("");
  const [orderSearchTerm, setOrderSearchTerm] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => {
      setOrderSearchTerm(orderSearch.trim());
      setOffset(0);
    }, 300);
    return () => clearTimeout(timer);
  }, [orderSearch, setOffset]);
  const query = useQuery({
    queryKey: [
      "orders",
      offset,
      stage ?? null,
      weekRangeFilter?.from || null,
      weekRangeFilter?.to || null,
      orderSearchTerm || null,
    ],
    enabled: !isAdmin || !!stage,
    queryFn: () => {
      const params = new URLSearchParams({ offset: String(offset) });
      if (stage) params.set("stage", stage);
      if (orderSearchTerm) params.set("search", orderSearchTerm);
      if (weekRangeFilter) {
        params.set("from", weekRangeFilter.from);
        params.set("to", weekRangeFilter.to);
      }
      return api<Page<Order>>(`/orders?${params.toString()}`);
    },
  });
  const catalog = useQuery({
    queryKey: ["products", "picker"],
    queryFn: fetchProducts,
    enabled: user.role !== "ADMIN",
  });
  const write = useWrite();
  const available = useMemo(
    () =>
      (catalog.data?.items || []).filter(
        (product) => product.active && !product.needsMigration,
      ),
    [catalog.data],
  );
  const updateWeek = (patch: Partial<{ from: string; to: string }>) => {
    setOffset(0);
    setWeekRangeFilter((current) => {
      const base = current || orderWindow();
      const next = { ...base, ...patch };
      if (next.from > next.to) {
        if (patch.from) next.to = next.from;
        else next.from = next.to;
      }
      return next;
    });
  };
  const changeView = (next: OrdersView) => {
    setView(next);
    setOffset(0);
  };

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Đơn cấp hàng</h1>
          <p>
            {isAdmin
              ? "Duyệt, chuẩn bị, giao và theo dõi đơn theo tuần hiện tại."
              : "Tạo yêu cầu cấp hàng và theo dõi hàng thực nhận."}
          </p>
        </div>
        {user.role === "DISTRIBUTOR" && (
          <button
            type="button"
            className="btn primary"
            onClick={() => setCreating(true)}
          >
            <Icon name="plus" size={17} /> Tạo yêu cầu
          </button>
        )}
      </header>

      {isAdmin && (
        <div className="toolbar">
          <Segmented
            value={view}
            onChange={changeView}
            items={[
              { value: "pending", label: "Chưa duyệt" },
              { value: "preparing", label: "Đang chuẩn bị hàng" },
              { value: "delivering", label: "Đang giao" },
              { value: "received", label: "Đã nhận" },
              { value: "missing", label: "Chưa đặt" },
              { value: "kpi", label: "Chưa đạt KPI" },
              { value: "summary", label: "Tổng hợp đơn" },
            ]}
          />
        </div>
      )}

      {isAdmin && weekRangeFilter && (
        <div className="toolbar">
          <small className="muted">
            Đơn tạo {rangeLabel(weekRangeFilter.from, weekRangeFilter.to)}
          </small>
          <div className="toolbar-filters">
            {isStageView(view) && (
              <div className="search-box compact">
                <Icon name="search" size={18} />
                <input
                  type="search"
                  placeholder="Tìm tên khách hàng"
                  value={orderSearch}
                  onChange={(event) => setOrderSearch(event.target.value)}
                  aria-label="Tìm đơn theo tên khách hàng"
                />
              </div>
            )}
            <button
              type="button"
              className="btn sm"
              aria-expanded={filterOpen}
              onClick={() => setFilterOpen((open) => !open)}
            >
              <Icon name="calendar" size={16} />
              {filterOpen ? "Đóng bộ lọc" : "Bộ lọc"}
            </button>
            {filterOpen && (
              <WeekPicker
                from={weekRangeFilter.from}
                to={weekRangeFilter.to}
                setFrom={(value) => updateWeek({ from: value })}
                setTo={(value) => updateWeek({ to: value })}
                onCurrent={() => {
                  setOffset(0);
                  setWeekRangeFilter(orderWindow());
                }}
              />
            )}
          </div>
        </div>
      )}

      {isAdmin && !isStageView(view) && weekRangeFilter && (
        <OrderStatisticsPanel
          tab={view}
          from={orderWeekKey(weekRangeFilter.from)}
          to={orderWeekKey(weekRangeFilter.to)}
          rangeFrom={weekRangeFilter.from}
          rangeTo={weekRangeFilter.to}
          onReceive={setReceivingId}
          onCorrectReceipt={setCorrectingId}
        />
      )}

      {(!isAdmin || isStageView(view)) && (
        <>
          {!isAdmin && (
            <div className="toolbar">
              <small className="muted">
                {weekRangeFilter
                  ? `Đơn tạo ${rangeLabel(weekRangeFilter.from, weekRangeFilter.to)}`
                  : "Tất cả đơn đã tạo"}
              </small>
              <div className="toolbar-filters">
                {weekRangeFilter && (
                  <WeekPicker
                    from={weekRangeFilter.from}
                    to={weekRangeFilter.to}
                    setFrom={(value) => updateWeek({ from: value })}
                    setTo={(value) => updateWeek({ to: value })}
                    onCurrent={() => {
                      setOffset(0);
                      setWeekRangeFilter(orderWindow());
                    }}
                  />
                )}
                <button
                  type="button"
                  className="btn sm"
                  onClick={() => {
                    setOffset(0);
                    setWeekRangeFilter(
                      weekRangeFilter ? null : orderWindow(),
                    );
                  }}
                >
                  {weekRangeFilter ? "Tất cả đơn" : "Đơn tuần này"}
                </button>
              </div>
            </div>
          )}
          {query.error && <ErrorNotice error={query.error} />}
      {query.isPending && <p className="loading">Đang tải đơn hàng…</p>}

      {!isAdmin && (
        <section className="panel catalog-panel">
          <div className="section-head">
            <div>
              <h2>Danh mục sản phẩm</h2>
              <small>Sản phẩm đang cấp tại kho trung tâm.</small>
            </div>
            {catalog.data && (
              <Badge tone="green">{available.length} sản phẩm</Badge>
            )}
          </div>
          {catalog.error && <ErrorNotice error={catalog.error} />}
          {catalog.isPending && <p className="loading">Đang tải sản phẩm…</p>}
          {!catalog.isPending && !available.length && (
            <p className="muted">Chưa có sản phẩm đang cấp.</p>
          )}
          <div className="catalog-grid">
            {available.map((product) => (
              <article className="catalog-card" key={product.id}>
                {product.image ? (
                  <img
                    className="catalog-image"
                    src={product.image}
                    alt={product.name}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <span
                    className="catalog-image placeholder"
                    aria-hidden="true"
                  >
                    <Icon name="inventory" size={22} />
                  </span>
                )}
                <strong>{product.name}</strong>
                <small>{money(product.price)}</small>
                <small className="catalog-stock">
                  Còn {product.stock ?? "—"}
                </small>
              </article>
            ))}
          </div>
        </section>
      )}

      {query.data && !query.data.items.length && (
        <EmptyState
          icon="orders"
          title={
            isAdmin && isStageView(view) && orderSearchTerm
              ? "Không tìm thấy đơn phù hợp"
              : weekRangeFilter
                ? isAdmin && isStageView(view)
                  ? `Không có đơn ${stageLabels[view]} trong tuần đã chọn`
                  : "Không có đơn trong tuần đã chọn"
                : "Không có đơn đang xử lý"
          }
          description={
            isAdmin && isStageView(view) && orderSearchTerm
              ? "Thử tên khách khác hoặc xoá ô tìm kiếm."
              : weekRangeFilter
                ? isAdmin
                  ? "Bấm “Bộ lọc” để chọn khoảng ngày khác."
                  : "Đổi tuần hoặc chọn “Tất cả đơn” để xem các đơn khác."
                : user.role === "DISTRIBUTOR"
                  ? "Tạo yêu cầu đầu tiên để giữ hàng từ kho trung tâm; đơn đã nhận đủ được ẩn khỏi danh sách."
                  : "Yêu cầu từ thành viên sẽ xuất hiện tại đây; đơn đã nhận đủ được ẩn khỏi danh sách."
          }
          action={
            weekRangeFilter ? (
              isAdmin ? (
                <button
                  type="button"
                  className="btn"
                  onClick={() => setFilterOpen(true)}
                >
                  Đổi tuần
                </button>
              ) : (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setOffset(0);
                    setWeekRangeFilter(null);
                  }}
                >
                  Xem tất cả đơn
                </button>
              )
            ) : user.role === "DISTRIBUTOR" ? (
              <button
                type="button"
                className="btn primary"
                onClick={() => setCreating(true)}
              >
                Tạo yêu cầu
              </button>
            ) : undefined
          }
        />
      )}

      <div className="card-list">
        {query.data?.items.map((order) => (
          <OrderCard
            key={order.id}
            order={order}
            isAdmin={isAdmin}
            onReceive={() => setReceivingId(order.id)}
            onEdit={() => setEditing(order)}
            onUndoReceipts={() => setCorrectingId(order.id)}
            onCancel={() => setCanceling(order)}
            onDelete={() => setDeleting(order)}
          />
        ))}
      </div>

      {!!query.data?.items.length && (
        <PageControls
          offset={offset}
          hasMore={query.data.hasMore}
          onChange={setOffset}
        />
      )}

      {(creating || editing) && (
        <OrderDialog
          key={editing?.id || "new"}
          editing={editing}
          onClose={() => {
            setCreating(false);
            setEditing(null);
          }}
        />
      )}

      <ConfirmDialog
        open={!!canceling}
        title="Hủy phần chưa nhận?"
        description="Phần hàng chưa thực nhận sẽ được trả lại kho. Thao tác này không thể hoàn tác."
        confirmLabel="Hủy phần chưa nhận"
        danger
        pending={write.isPending}
        onClose={() => setCanceling(null)}
        onConfirm={() => {
          if (!canceling) return;
          write.mutate(
            {
              path: `/orders/${canceling.id}/status`,
              method: "PUT",
              body: { status: "CANCELLED", version: canceling.version },
            },
            { onSuccess: () => setCanceling(null) },
          );
        }}
      />
      {deleting && (
        <DeleteOrderDialog
          order={deleting}
          onClose={() => setDeleting(null)}
        />
      )}
      <MutationStatus pending={write.isPending} error={write.error} />
        </>
      )}

      {receivingId && (
        <ReceiptDialog
          orderId={receivingId}
          onClose={() => setReceivingId(null)}
        />
      )}

      {correctingId && (
        <ReceiptCorrectionDialog
          orderId={correctingId}
          onClose={() => setCorrectingId(null)}
        />
      )}
    </>
  );
}

function OrderCard({
  order,
  isAdmin,
  onReceive,
  onEdit,
  onUndoReceipts,
  onCancel,
  onDelete,
}: {
  order: Order;
  isAdmin: boolean;
  onReceive: () => void;
  onEdit: () => void;
  onUndoReceipts: () => void;
  onCancel: () => void;
  onDelete: () => void;
}) {
  const write = useWrite();
  const status = orderStatus[order.status] || {
    label: order.status,
    tone: "gray" as const,
  };
  const canPack = ["APPROVED", "PARTIALLY_RECEIVED"].includes(order.status);
  const packed = !!order.packedAt;
  const received = order.items.reduce(
    (sum, item) => sum + item.receivedQuantity,
    0,
  );
  const requested = order.items.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <article className="order-card">
      <div className="order-top">
        <div>
          <Badge tone={status.tone}>{status.label}</Badge>
          {packed && <Badge tone="green">Đã đóng gói</Badge>}
          <span className="period-chip">Tuần {order.intendedPeriodId}</span>
        </div>
        <span className="order-date">{date(order.createdAt)}</span>
      </div>
      <div className="order-main">
        <div>
          <h2>{isAdmin ? order.memberName : "Yêu cầu cấp hàng"}</h2>
          <p>
            {order.items.length} sản phẩm · đã nhận {received}/{requested}
          </p>
        </div>
        <strong className="order-total">{money(order.totalAmount)}</strong>
      </div>

      <details className="order-details">
        <summary>
          Chi tiết sản phẩm <Icon name="down" size={16} />
        </summary>
        <div className="line-list">
          {order.items.map((item) => (
            <div className="line-row" key={item.productId}>
              <span>
                <strong>{item.productName}</strong>
                <small>{money(item.price)} / sản phẩm</small>
              </span>
              <span>
                {item.receivedQuantity}/{item.quantity}
                <small>đã nhận</small>
              </span>
            </div>
          ))}
        </div>
      </details>

      <div className="order-actions">
        {isAdmin && order.status === "PENDING" && (
          <>
            <button
              type="button"
              className="btn sm primary"
              disabled={write.isPending}
              onClick={() =>
                write.mutate({
                  path: `/orders/${order.id}/status`,
                  method: "PUT",
                  body: { status: "APPROVED", version: order.version },
                })
              }
            >
              Duyệt
            </button>
            <button
              type="button"
              className="btn sm"
              disabled={write.isPending}
              onClick={() =>
                write.mutate({
                  path: `/orders/${order.id}/status`,
                  method: "PUT",
                  body: { status: "REJECTED", version: order.version },
                })
              }
            >
              Từ chối
            </button>
          </>
        )}
        {order.status === "PENDING" && (
          <button type="button" className="btn sm ghost" onClick={onEdit}>
            Sửa yêu cầu
          </button>
        )}
        {isAdmin && canPack && (
          <button
            type="button"
            className={`btn sm ${packed ? "ghost" : "primary"}`}
            disabled={write.isPending}
            onClick={() =>
              write.mutate({
                path: `/orders/${order.id}/packing`,
                method: "PUT",
                body: { packed: !packed, version: order.version },
              })
            }
          >
            {packed ? "Bỏ đóng gói" : "Đóng gói xong"}
          </button>
        )}
        {isAdmin &&
          (order.status === "PARTIALLY_RECEIVED" ||
            (order.status === "APPROVED" && packed)) && (
            <button type="button" className="btn sm primary" onClick={onReceive}>
              Xác nhận nhận hàng
            </button>
          )}
        {["RECEIVED", "PARTIALLY_RECEIVED"].includes(order.status) && (
          <button type="button" className="btn sm ghost" onClick={onUndoReceipts}>
            Sửa xác nhận nhận hàng
          </button>
        )}
        {["PENDING", "APPROVED", "PARTIALLY_RECEIVED"].includes(
          order.status,
        ) && (
          <button type="button" className="btn sm ghost danger-text" onClick={onCancel}>
            Hủy phần chưa nhận
          </button>
        )}
        {isAdmin && ["CANCELLED", "REJECTED"].includes(order.status) && (
          <button
            type="button"
            className="btn sm ghost danger-text"
            onClick={onDelete}
          >
            Xóa
          </button>
        )}
        <MutationStatus pending={write.isPending} error={write.error} />
      </div>
    </article>
  );
}

function DeleteOrderDialog({
  order,
  onClose,
}: {
  order: Order;
  onClose: () => void;
}) {
  const write = useWrite();
  const [reason, setReason] = useState("");
  const status = orderStatus[order.status]?.label || order.status;
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Xóa đơn · ${order.memberName || "Khách"}`}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Hủy
          </button>
          <button
            type="submit"
            form="delete-order-form"
            className="btn danger"
            disabled={write.isPending || !reason.trim()}
          >
            Xóa đơn
          </button>
        </>
      }
    >
      <form
        id="delete-order-form"
        onSubmit={(event) => {
          event.preventDefault();
          write.mutate(
            {
              path: `/orders/${order.id}`,
              method: "DELETE",
              body: { reason: reason.trim() },
            },
            { onSuccess: onClose },
          );
        }}
      >
        <p className="dialog-text">
          Đơn <strong>{status.toLowerCase()}</strong> của{" "}
          <strong>{order.memberName || "khách"}</strong> sẽ được ẩn khỏi danh
          sách. Đợt nhận hàng (nếu có) và lịch sử kho vẫn được giữ nguyên, có
          thể khôi phục khi cần. Lý do và snapshot đơn được lưu trong lịch sử
          thao tác để đối soát.
        </p>
        <p className="fine-print">
          Tuần {order.intendedPeriodId} · {order.items.length} sản phẩm ·{" "}
          {money(order.totalAmount)}. Chỉ ẩn được đơn đã hủy hoặc bị từ chối.
        </p>
        <Field label="Lý do xóa">
          <textarea
            autoFocus
            required
            maxLength={200}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Ví dụ: đơn tạo nhầm, khách xác nhận hủy"
          />
        </Field>
        <MutationStatus pending={write.isPending} error={write.error} />
      </form>
    </Dialog>
  );
}

const csvCell = (value: string | number) =>
  `"${String(value).replaceAll('"', '""')}"`;

function downloadOrderStatistics(data: OrderStatistics) {
  const lines = [
    ["Tuần", "Sản phẩm", "Khách hàng", "Số lượng cần lấy", "Đơn", "Giá trị"].map(
      csvCell,
    ),
  ];
  for (const week of data.weeks)
    for (const product of week.products)
      for (const member of product.members)
        lines.push(
          [
            week.periodId,
            product.productName,
            member.memberName,
            member.quantity,
            member.orders,
            member.amount,
          ].map(csvCell),
        );
  const blob = new Blob([`\uFEFF${lines.map((row) => row.join(",")).join("\n")}`], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `don-dat-hang-${data.from}-${data.to}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

function downloadNotOrderedMembers(
  data: OrderStatistics,
  weeks: OrderStatistics["weeks"],
) {
  const lines = [["Tuần", "Thành viên", "Ban"].map(csvCell)];
  for (const week of weeks)
    for (const member of week.notOrderedMembers)
      lines.push([week.periodId, member.memberName, member.group].map(csvCell));
  const blob = new Blob(
    [`\uFEFF${lines.map((row) => row.join(",")).join("\n")}`],
    { type: "text/csv;charset=utf-8" },
  );
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `thanh-vien-chua-dat-${data.from}-${data.to}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

function downloadUnreceivedOrders(
  data: OrderStatistics,
  weeks: OrderStatistics["weeks"],
) {
  const lines = [
    [
      "Tuần",
      "Khách hàng",
      "Ban",
      "Trạng thái",
      "Sản phẩm",
      "Đã đặt",
      "Đã nhận",
      "Còn lại",
      "Ngày đặt",
    ].map(csvCell),
  ];
  for (const week of weeks)
    for (const order of week.unreceivedOrders)
      for (const line of order.lines)
        lines.push(
          [
            week.periodId,
            order.memberName,
            order.group,
            orderStatus[order.status]?.label || order.status,
            line.productName,
            line.quantity,
            line.receivedQuantity,
            line.remainingQuantity,
            order.createdAt,
          ].map(csvCell),
        );
  const blob = new Blob(
    [`\uFEFF${lines.map((row) => row.join(",")).join("\n")}`],
    { type: "text/csv;charset=utf-8" },
  );
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `don-chua-nhan-${data.from}-${data.to}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

function downloadReceivedOrders(
  data: OrderStatistics,
  weeks: OrderStatistics["weeks"],
) {
  const lines = [
    [
      "Tuần dự kiến",
      "Khách hàng",
      "Ban",
      "Trạng thái",
      "Sản phẩm",
      "Đã đặt",
      "Đã nhận",
      "Còn lại",
      "Lần nhận gần nhất",
      "Tuần nhận thực tế",
    ].map(csvCell),
  ];
  for (const week of weeks)
    for (const order of week.receivedOrders)
      for (const line of order.lines)
        lines.push(
          [
            week.periodId,
            order.memberName,
            order.group,
            orderStatus[order.status]?.label || order.status,
            line.productName,
            line.quantity,
            line.receivedQuantity,
            Math.max(line.quantity - line.receivedQuantity, 0),
            date(order.lastReceivedAt),
            order.receivedWeeks.join(", "),
          ].map(csvCell),
        );
  const blob = new Blob(
    [`\uFEFF${lines.map((row) => row.join(",")).join("\n")}`],
    { type: "text/csv;charset=utf-8" },
  );
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `don-da-nhan-${data.from}-${data.to}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

function downloadKpiChecks(
  data: OrderStatistics,
  weeks: { periodId: string; rows: OrderStatKpiCheck[] }[],
) {
  const lines = [
    [
      "Tuần",
      "Thành viên",
      "Ban",
      "Đơn",
      "Chờ duyệt",
      "Giá trị đặt",
      "KPI tuần",
      "Đạt (%)",
      "Còn thiếu",
      "Kết quả",
    ].map(csvCell),
  ];
  for (const week of weeks)
    for (const check of week.rows) {
      const gap =
        check.targetRevenue == null
          ? null
          : Math.max(0, check.targetRevenue - check.amount);
      lines.push(
        [
          week.periodId,
          check.memberName,
          check.group,
          check.orders,
          check.pendingOrders,
          check.amount,
          check.targetRevenue ?? "",
          check.achievement == null ? "" : check.achievement.toFixed(1),
          gap ?? "",
          check.targetRevenue == null
            ? "Chưa có KPI"
            : check.belowKpi
              ? "Chưa đạt"
              : "Đạt",
        ].map(csvCell),
      );
    }
  const blob = new Blob(
    [`\uFEFF${lines.map((row) => row.join(",")).join("\n")}`],
    { type: "text/csv;charset=utf-8" },
  );
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `kiem-tra-kpi-${data.from}-${data.to}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

function WeekPicker({
  from,
  to,
  setFrom,
  setTo,
  onCurrent,
}: {
  from: string;
  to: string;
  setFrom: (value: string) => void;
  setTo: (value: string) => void;
  onCurrent: () => void;
}) {
  return (
    <div className="week-picker">
      <input
        type="date"
        aria-label="Từ ngày"
        value={from}
        onChange={(event) => {
          if (!event.target.value) return;
          setFrom(event.target.value);
        }}
      />
      <span className="range-dash">–</span>
      <input
        type="date"
        aria-label="Đến ngày"
        value={to}
        onChange={(event) => {
          if (!event.target.value) return;
          setTo(event.target.value);
        }}
      />
      <button type="button" className="btn sm" onClick={onCurrent}>
        Tuần này
      </button>
    </div>
  );
}

function OrderStatisticsPanel({
  tab,
  from,
  to,
  rangeFrom,
  rangeTo,
  onReceive,
  onCorrectReceipt,
}: {
  tab: OrderStatsView;
  from: string;
  to: string;
  rangeFrom: string;
  rangeTo: string;
  onReceive: (orderId: string) => void;
  onCorrectReceipt: (orderId: string) => void;
}) {
  const [onlyBelow, setOnlyBelow] = useState(true);
  const [banFilter, setBanFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const query = useQuery({
    queryKey: ["order-statistics", from, to, rangeFrom, rangeTo],
    queryFn: () =>
      api<OrderStatistics>(
        `/orders/statistics?from=${from}&to=${to}&createdFrom=${rangeFrom}&createdTo=${rangeTo}`,
      ),
  });
  const groupsQuery = useQuery({
    queryKey: ["groups"],
    queryFn: () => api<Page<Group>>("/groups?limit=200"),
  });
  const data = query.data;
  const hasRows = !!data?.weeks.some((week) => week.products.length);
  const term = search.trim().toLowerCase();
  const isFiltered = banFilter !== "ALL" || !!term;
  const inBan = (group: string) =>
    banFilter === "ALL" ||
    (banFilter === "NONE" ? !group : group === banFilter);
  const groupOptions = useMemo(() => {
    const names = new Set<string>();
    for (const group of groupsQuery.data?.items || []) names.add(group.name);
    for (const week of data?.weeks || []) {
      for (const member of week.notOrderedMembers)
        if (member.group) names.add(member.group);
      for (const order of week.unreceivedOrders)
        if (order.group) names.add(order.group);
      for (const order of week.receivedOrders)
        if (order.group) names.add(order.group);
      for (const check of week.kpiChecks)
        if (check.group) names.add(check.group);
    }
    return [...names].sort((a, b) => a.localeCompare(b, "vi"));
  }, [groupsQuery.data, data]);
  const missingFor = (week: OrderStatistics["weeks"][number]) =>
    week.notOrderedMembers.filter(
      (member) =>
        inBan(member.group) &&
        (!term ||
          member.memberName.toLowerCase().includes(term) ||
          (member.group || "").toLowerCase().includes(term)),
    );
  const unreceivedFor = (week: OrderStatistics["weeks"][number]) =>
    week.unreceivedOrders.filter(
      (order) =>
        inBan(order.group) &&
        (!term ||
          order.memberName.toLowerCase().includes(term) ||
          (order.group || "").toLowerCase().includes(term) ||
          order.lines.some((line) =>
            line.productName.toLowerCase().includes(term),
          )),
    );
  const receivedFor = (week: OrderStatistics["weeks"][number]) =>
    week.receivedOrders.filter(
      (order) =>
        inBan(order.group) &&
        (!term ||
          order.memberName.toLowerCase().includes(term) ||
          (order.group || "").toLowerCase().includes(term) ||
          order.lines.some((line) =>
            line.productName.toLowerCase().includes(term),
          )),
    );
  const missingWeeks = data
    ? data.weeks.map((week) => ({
        ...week,
        notOrderedMembers: missingFor(week),
      }))
    : [];
  const unreceivedWeeks = data
    ? data.weeks.map((week) => ({
        ...week,
        unreceivedOrders: unreceivedFor(week),
      }))
    : [];
  const missingTotal = missingWeeks.reduce(
    (sum, week) => sum + week.notOrderedMembers.length,
    0,
  );
  const unreceivedOrdersTotal = unreceivedWeeks.reduce(
    (sum, week) => sum + week.unreceivedOrders.length,
    0,
  );
  const unreceivedMembersTotal = unreceivedWeeks.reduce(
    (sum, week) =>
      sum + new Set(week.unreceivedOrders.map((order) => order.memberId)).size,
    0,
  );
  const unreceivedQuantityTotal = unreceivedWeeks.reduce(
    (sum, week) =>
      sum +
      week.unreceivedOrders.reduce(
        (weekSum, order) => weekSum + order.remainingQuantity,
        0,
      ),
    0,
  );
  const receivedViewWeeks = data
    ? data.weeks.map((week) => ({
        ...week,
        receivedOrders: receivedFor(week),
      }))
    : [];
  const receivedOrderRowsTotal = receivedViewWeeks.reduce(
    (sum, week) => sum + week.receivedOrders.length,
    0,
  );
  const receivedMembersTotal = new Set(
    receivedViewWeeks.flatMap((week) =>
      week.receivedOrders.map((order) => order.memberId),
    ),
  ).size;
  const receivedQuantityTotal = receivedViewWeeks.reduce(
    (sum, week) =>
      sum +
      week.receivedOrders.reduce(
        (weekSum, order) => weekSum + order.receivedQuantity,
        0,
      ),
    0,
  );
  const receivedPartialTotal = receivedViewWeeks.reduce(
    (sum, week) =>
      sum +
      week.receivedOrders.filter((order) => order.remainingQuantity > 0)
        .length,
    0,
  );
  const kpiChecksFor = (week: OrderStatistics["weeks"][number]) =>
    week.kpiChecks.filter(
      (check) =>
        inBan(check.group) &&
        (!term ||
          check.memberName.toLowerCase().includes(term) ||
          (check.group || "").toLowerCase().includes(term)),
    );
  const kpiWeeks = data
    ? data.weeks.map((week) => {
        const checks = kpiChecksFor(week);
        return {
          periodId: week.periodId,
          checks,
          rows: checks.filter((check) => !onlyBelow || check.belowKpi),
          below: checks.filter((check) => check.belowKpi).length,
          noKpi: checks.filter((check) => check.targetRevenue == null).length,
        };
      })
    : [];
  const kpiOrderedTotal = kpiWeeks.reduce(
    (sum, week) => sum + week.checks.length,
    0,
  );
  const kpiBelowTotal = kpiWeeks.reduce((sum, week) => sum + week.below, 0);
  const kpiNoKpiTotal = kpiWeeks.reduce((sum, week) => sum + week.noKpi, 0);
  const kpiGapTotal = kpiWeeks.reduce(
    (sum, week) =>
      sum +
      week.checks.reduce(
        (weekSum, check) =>
          weekSum +
          (check.belowKpi && check.targetRevenue != null
            ? check.targetRevenue - check.amount
            : 0),
        0,
      ),
    0,
  );
  const kpiExportWeeks = kpiWeeks.map((week) => ({
    periodId: week.periodId,
    rows: week.rows,
  }));
  const tabTitle =
    tab === "summary"
      ? "Đơn đã duyệt cần lấy"
      : tab === "missing"
        ? "Thành viên chưa đặt hàng"
        : tab === "kpi"
          ? "Kiểm tra KPI đặt hàng"
          : tab === "received"
            ? "Khách đã nhận hàng"
            : "Khách chưa nhận hàng";
  return (
    <>
      <section className="panel">
        <div className="section-head">
          <div>
            <h2>{tabTitle}</h2>
            {data && (
              <small>
                Đơn tạo {rangeLabel(rangeFrom, rangeTo)} · cập nhật{" "}
                {date(data.asOfRecordedAt)}
              </small>
            )}
          </div>
        </div>
        {tab !== "summary" && (
          <div className="toolbar stats-filters">
            {tab === "kpi" && (
              <label className="kpi-check-toggle">
                <input
                  type="checkbox"
                  checked={onlyBelow}
                  onChange={(event) => setOnlyBelow(event.target.checked)}
                />
                Chỉ hiện chưa đạt
              </label>
            )}
            <div className="toolbar-filters">
              <select
                className="toolbar-select"
                value={banFilter}
                onChange={(event) => setBanFilter(event.target.value)}
                aria-label="Lọc theo ban"
              >
                <option value="ALL">Tất cả ban</option>
                {groupOptions.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
                <option value="NONE">Chưa xếp ban</option>
              </select>
              <div className="search-box compact">
                <Icon name="search" size={18} />
                <input
                  placeholder={
                    tab === "missing" || tab === "kpi"
                      ? "Lọc theo tên thành viên"
                      : "Lọc theo khách hàng hoặc sản phẩm"
                  }
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  aria-label="Lọc thống kê"
                />
              </div>
            </div>
          </div>
        )}
        {query.error && <ErrorNotice error={query.error} />}
        {query.isPending && <p className="loading">Đang tổng hợp đơn…</p>}
        {data && (
          <>
            {tab === "summary" ? (
              <>
                <div className="stat-grid">
                  <StatCard
                    label="Tổng số lượng cần lấy"
                    value={`${data.totals.quantity} sản phẩm`}
                    icon="inventory"
                  />
                  <StatCard
                    label="Đơn đã duyệt"
                    value={`${data.totals.orders} đơn`}
                    icon="orders"
                    tone="blue"
                  />
                  <StatCard
                    label="Khách hàng"
                    value={`${data.totals.members} khách`}
                    icon="team"
                    tone="amber"
                  />
                  <StatCard
                    label="Giá trị hàng còn lại"
                    value={money(data.totals.amount)}
                    icon="finance"
                    tone="gray"
                  />
                </div>
                <div className="actions">
                  <button
                    type="button"
                    className="btn primary"
                    disabled={!hasRows}
                    onClick={() => data && downloadOrderStatistics(data)}
                  >
                    Xuất CSV để đặt nhà máy
                  </button>
                </div>
              </>
            ) : tab === "missing" ? (
              <>
                <p className="muted">
                  {missingTotal} lượt thành viên chưa đặt
                  {isFiltered
                    ? " khớp bộ lọc"
                    : " trong khoảng tuần đã chọn"}
                  .
                </p>
                <div className="actions">
                  <button
                    type="button"
                    className="btn primary"
                    disabled={!missingTotal}
                    onClick={() => data && downloadNotOrderedMembers(data, missingWeeks)}
                  >
                    Xuất CSV thành viên chưa đặt
                  </button>
                </div>
              </>
            ) : tab === "kpi" ? (
              <>
                <div className="stat-grid">
                  <StatCard
                    label="Lượt thành viên đã đặt"
                    value={`${kpiOrderedTotal} lượt`}
                    icon="team"
                    tone="blue"
                  />
                  <StatCard
                    label="Lượt chưa đạt KPI"
                    value={`${kpiBelowTotal} lượt`}
                    icon="alert"
                    tone="amber"
                  />
                  <StatCard
                    label="Chưa có KPI"
                    value={`${kpiNoKpiTotal} lượt`}
                    icon="info"
                    tone="gray"
                  />
                  <StatCard
                    label="Tổng còn thiếu"
                    value={money(kpiGapTotal)}
                    icon="finance"
                  />
                </div>
                <p className="muted">
                  Tổng giá trị tất cả đơn đã đặt trong tuần, gồm đơn chờ duyệt;
                  không tính đơn hủy hoặc bị từ chối. Ưu tiên mục tiêu riêng
                  của thành viên, sau đó mới dùng KPI chung theo giai đoạn.
                  {isFiltered ? " Số liệu đang tính theo bộ lọc." : ""}
                </p>
                <div className="actions">
                  <button
                    type="button"
                    className="btn primary"
                    disabled={!kpiExportWeeks.some((week) => week.rows.length)}
                    onClick={() => data && downloadKpiChecks(data, kpiExportWeeks)}
                  >
                    Xuất CSV kiểm tra KPI
                  </button>
                </div>
              </>
            ) : tab === "received" ? (
              <>
                <div className="stat-grid">
                  <StatCard
                    label="Lượt đơn đã nhận"
                    value={`${receivedOrderRowsTotal} lượt`}
                    icon="orders"
                    tone="green"
                  />
                  <StatCard
                    label="Sản phẩm đã nhận"
                    value={`${receivedQuantityTotal} sản phẩm`}
                    icon="inventory"
                    tone="blue"
                  />
                  <StatCard
                    label="Khách đã nhận"
                    value={`${receivedMembersTotal} khách`}
                    icon="team"
                    tone="amber"
                  />
                  <StatCard
                    label="Đơn còn thiếu hàng"
                    value={`${receivedPartialTotal} đơn`}
                    icon="alert"
                    tone="gray"
                  />
                </div>
                <p className="muted">
                  Đơn có ít nhất một đợt nhận hàng, nhóm theo tuần dự kiến của
                  đơn; ngày nhận thực tế có thể ở tuần sau. Số lượng đã nhận là
                  lũy kế của đơn.
                  {isFiltered ? " Số liệu đang tính theo bộ lọc." : ""}
                </p>
                <div className="actions">
                  <button
                    type="button"
                    className="btn primary"
                    disabled={!receivedOrderRowsTotal}
                    onClick={() => data && downloadReceivedOrders(data, receivedViewWeeks)}
                  >
                    Xuất CSV đơn đã nhận
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="stat-grid">
                  <StatCard
                    label="Đơn chưa nhận đủ"
                    value={`${unreceivedOrdersTotal} đơn`}
                    icon="orders"
                    tone="amber"
                  />
                  <StatCard
                    label="Số lượng còn lại"
                    value={`${unreceivedQuantityTotal} sản phẩm`}
                    icon="inventory"
                    tone="blue"
                  />
                  <StatCard
                    label="Khách chưa nhận"
                    value={`${unreceivedMembersTotal} lượt khách`}
                    icon="team"
                    tone="gray"
                  />
                </div>
                <p className="muted">
                  Đơn đã duyệt nhưng chưa nhận đủ trong tuần dự kiến; phần đã
                  nhận được trừ khỏi số lượng còn lại.
                  {isFiltered ? " Số liệu đang tính theo bộ lọc." : ""}
                </p>
                <div className="actions">
                  <button
                    type="button"
                    className="btn primary"
                    disabled={!unreceivedOrdersTotal}
                    onClick={() => data && downloadUnreceivedOrders(data, unreceivedWeeks)}
                  >
                    Xuất CSV đơn chưa nhận
                  </button>
                </div>
              </>
            )}
          </>
        )}
      </section>

      {tab === "summary" &&
        data?.weeks.map((week) => (
          <section className="panel" key={week.periodId}>
            <div className="section-head">
              <div>
                <h2>Tuần {week.periodId}</h2>
                <small>{weekRange(week.periodId, week.periodId)}</small>
              </div>
              <div className="metric-chips">
                <span>
                  <strong>{week.quantity}</strong> sản phẩm
                </span>
                <span>
                  <strong>{week.orders}</strong> đơn
                </span>
                <span>
                  <strong>{week.members}</strong> khách
                </span>
                <span>
                  <strong>{money(week.amount)}</strong>
                </span>
                <span>
                  <strong>{week.notOrderedMembers.length}</strong> chưa đặt
                </span>
                <span>
                  <strong>{week.unreceivedOrders.length}</strong> chưa nhận
                </span>
                <span>
                  <strong>{week.receivedOrders.length}</strong> đã nhận
                </span>
              </div>
            </div>
            {week.products.length ? (
              <div className="stock-list">
                {week.products.map((product) => (
                  <details className="stats-product" key={product.productId}>
                    <summary>
                      <span className="stock-name">
                        <strong>{product.productName}</strong>
                        <small>
                          {product.members.length} khách đã đặt · bấm để xem
                        </small>
                      </span>
                      <span className="stock-metrics">
                        <span>
                          <b>{product.quantity}</b>
                          <small>Cần lấy</small>
                        </span>
                        <span>
                          <b>{product.orders}</b>
                          <small>Đơn</small>
                        </span>
                        <span>
                          <b>{money(product.amount)}</b>
                          <small>Giá trị</small>
                        </span>
                        <span>
                          <b>{product.members.length}</b>
                          <small>Khách</small>
                        </span>
                      </span>
                    </summary>
                    <div className="line-list">
                      {product.members.map((member) => (
                        <div className="line-row" key={member.memberId}>
                          <span>
                            <strong>{member.memberName}</strong>
                            <small>{member.orders} đơn</small>
                          </span>
                          <span>
                            {member.quantity}
                            <small>{money(member.amount)}</small>
                          </span>
                        </div>
                      ))}
                    </div>
                  </details>
                ))}
              </div>
            ) : (
              <p className="muted">
                Không có đơn đã duyệt cần lấy trong tuần này.
              </p>
            )}
          </section>
        ))}

      {tab === "missing" &&
        data?.weeks.map((week) => {
          const missing = missingFor(week);
          return (
            <section className="panel" key={week.periodId}>
              <div className="section-head">
                <div>
                  <h2>Tuần {week.periodId}</h2>
                  <small>{weekRange(week.periodId, week.periodId)}</small>
                </div>
                <div className="metric-chips">
                  {!isFiltered && (
                    <>
                      <span>
                        <strong>{week.eligibleMembers}</strong> thành viên
                      </span>
                      <span>
                        <strong>{week.orderedMembers}</strong> đã đặt
                      </span>
                    </>
                  )}
                  <span>
                    <strong>{missing.length}</strong> chưa đặt
                  </span>
                </div>
              </div>
              {missing.length ? (
                <div className="line-list">
                  {missing.map((member) => (
                    <div className="line-row" key={member.memberId}>
                      <span>
                        <strong>{member.memberName}</strong>
                        <small>{member.group || "Chưa xếp ban"}</small>
                      </span>
                      <Badge tone="amber">Chưa đặt</Badge>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="muted">
                  {isFiltered
                    ? "Không có thành viên phù hợp với bộ lọc."
                    : week.eligibleMembers
                      ? "Tất cả thành viên đã đặt hàng trong tuần này."
                      : "Chưa có thành viên hoạt động trong tuần này."}
                </p>
              )}
            </section>
          );
        })}

      {tab === "kpi" &&
        kpiWeeks.map((week) => (
          <section className="panel" key={week.periodId}>
            <div className="section-head">
              <div>
                <h2>Tuần {week.periodId}</h2>
                <small>{weekRange(week.periodId, week.periodId)}</small>
              </div>
              <div className="metric-chips">
                <span>
                  <strong>{week.checks.length}</strong> thành viên đặt
                </span>
                <span>
                  <strong>{week.below}</strong> chưa đạt
                </span>
                {week.noKpi > 0 && (
                  <span>
                    <strong>{week.noKpi}</strong> chưa có KPI
                  </span>
                )}
              </div>
            </div>
            {week.rows.length ? (
              <div className="line-list">
                {week.rows.map((check) => {
                  const gap =
                    check.targetRevenue == null
                      ? null
                      : Math.max(0, check.targetRevenue - check.amount);
                  return (
                    <div className="kpi-member" key={check.memberId}>
                      <div className="line-row">
                        <span>
                          <strong>{check.memberName}</strong>
                          <small>
                            {check.group || "Chưa xếp ban"} · {check.orders} đơn
                            {check.pendingOrders > 0
                              ? ` · ${check.pendingOrders} chờ duyệt`
                              : ""}
                          </small>
                        </span>
                        <span>
                          <strong>Tổng {money(check.amount)}</strong>
                          <small>
                            KPI{" "}
                            {check.targetRevenue == null
                              ? "—"
                              : money(check.targetRevenue)}
                            {check.achievement == null
                              ? ""
                              : ` · ${check.achievement.toFixed(1)}%`}
                            {check.belowKpi && gap
                              ? ` · thiếu ${money(gap)}`
                              : ""}
                          </small>
                          <Badge
                            tone={
                              check.targetRevenue == null
                                ? "gray"
                                : check.belowKpi
                                  ? "red"
                                  : "green"
                            }
                          >
                            {check.targetRevenue == null
                              ? "Chưa có KPI"
                              : check.belowKpi
                                ? "Chưa đạt"
                                : "Đạt"}
                          </Badge>
                        </span>
                      </div>
                      {check.orderBreakdown?.length > 1 && (
                        <details className="kpi-order-breakdown">
                          <summary>
                            Cộng {check.orders} đơn · xem từng đơn
                          </summary>
                          <div className="line-list">
                            {check.orderBreakdown.map((order) => (
                              <div className="line-row" key={order.orderId}>
                                <span>
                                  <strong>{money(order.amount)}</strong>
                                  <small>{date(order.createdAt)}</small>
                                </span>
                                <span>
                                  {orderStatus[order.status]?.label ||
                                    order.status}
                                </span>
                              </div>
                            ))}
                          </div>
                        </details>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="muted">
                {!week.checks.length
                  ? "Chưa có thành viên nào đặt hàng trong tuần."
                  : week.checks.every(
                        (check) => check.targetRevenue == null,
                      )
                    ? "Chưa cấu hình KPI cho tuần này."
                    : "Tất cả thành viên đã đặt hàng đều đạt KPI."}
              </p>
            )}
          </section>
        ))}

      {tab === "unreceived" &&
        data?.weeks.map((week) => {
          const unreceived = unreceivedFor(week);
          const weekMembers = new Set(
            unreceived.map((order) => order.memberId),
          ).size;
          const weekQuantity = unreceived.reduce(
            (sum, order) => sum + order.remainingQuantity,
            0,
          );
          return (
            <section className="panel" key={week.periodId}>
              <div className="section-head">
                <div>
                  <h2>Tuần {week.periodId}</h2>
                  <small>{weekRange(week.periodId, week.periodId)}</small>
                </div>
                <div className="metric-chips">
                  <span>
                    <strong>{unreceived.length}</strong> đơn chưa nhận
                  </span>
                  <span>
                    <strong>{weekMembers}</strong> khách
                  </span>
                  <span>
                    <strong>{weekQuantity}</strong> sản phẩm còn lại
                  </span>
                  <span>
                    <strong>{receivedFor(week).length}</strong> đã nhận
                  </span>
                </div>
              </div>
              {unreceived.length ? (
                <div className="stock-list">
                  {unreceived.map((order) => (
                    <details
                      className="stats-product unreceived-order"
                      key={order.orderId}
                    >
                      <summary>
                        <span className="stock-name">
                          <strong>{order.memberName}</strong>
                          <small>
                            {order.group || "Chưa xếp ban"} ·{" "}
                            {date(order.createdAt)}
                          </small>
                        </span>
                        <span className="stock-metrics">
                          <span>
                            <b>{order.orderedQuantity}</b>
                            <small>Đã đặt</small>
                          </span>
                          <span>
                            <b>{order.receivedQuantity}</b>
                            <small>Đã nhận</small>
                          </span>
                          <span>
                            <b>{order.remainingQuantity}</b>
                            <small>Còn lại</small>
                          </span>
                          <span>
                            <Badge
                              tone={
                                order.status === "PARTIALLY_RECEIVED"
                                  ? "amber"
                                  : "blue"
                              }
                            >
                              {orderStatus[order.status]?.label || order.status}
                            </Badge>
                          </span>
                        </span>
                        <button
                          type="button"
                          className="btn sm primary unreceived-confirm"
                          onClick={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            onReceive(order.orderId);
                          }}
                        >
                          Xác nhận nhận hàng
                        </button>
                      </summary>
                      <div className="line-list">
                        {order.lines.map((line) => (
                          <div className="line-row" key={line.productId}>
                            <span>
                              <strong>{line.productName}</strong>
                              <small>
                                Đã nhận {line.receivedQuantity}/{line.quantity}
                              </small>
                            </span>
                            <span>
                              {line.remainingQuantity}
                              <small>còn lại</small>
                            </span>
                          </div>
                        ))}
                      </div>
                    </details>
                  ))}
                </div>
              ) : (
                <p className="muted">
                  {isFiltered
                    ? "Không có đơn phù hợp với bộ lọc."
                    : "Tất cả đơn đã duyệt trong tuần đã nhận đủ."}
                </p>
              )}
            </section>
          );
        })}

      {tab === "received" &&
        receivedViewWeeks.map((week) => {
          const weekMembers = new Set(
            week.receivedOrders.map((order) => order.memberId),
          ).size;
          const weekQuantity = week.receivedOrders.reduce(
            (sum, order) => sum + order.receivedQuantity,
            0,
          );
          const weekRemaining = week.receivedOrders.reduce(
            (sum, order) => sum + order.remainingQuantity,
            0,
          );
          return (
            <section className="panel" key={week.periodId}>
              <div className="section-head">
                <div>
                  <h2>Tuần {week.periodId}</h2>
                  <small>{weekRange(week.periodId, week.periodId)}</small>
                </div>
                <div className="metric-chips">
                  <span>
                    <strong>{week.receivedOrders.length}</strong> lượt đơn đã nhận
                  </span>
                  <span>
                    <strong>{weekMembers}</strong> khách
                  </span>
                  <span>
                    <strong>{weekQuantity}</strong> sản phẩm đã nhận
                  </span>
                  {weekRemaining > 0 && (
                    <span>
                      <strong>{weekRemaining}</strong> sản phẩm còn thiếu
                    </span>
                  )}
                </div>
              </div>
              {week.receivedOrders.length ? (
                <div className="stock-list">
                  {week.receivedOrders.map((order) => (
                    <details className="stats-product" key={order.orderId}>
                      <summary>
                        <span className="stock-name">
                          <strong>{order.memberName}</strong>
                          <small>
                            {order.group || "Chưa xếp ban"} ·{" "}
                            {order.receiptCount} đợt nhận
                            {order.receivedWeeks.length
                              ? ` · tuần nhận ${order.receivedWeeks.join(", ")}`
                              : ""}
                          </small>
                        </span>
                        <span className="stock-metrics">
                          <span>
                            <b>{order.orderedQuantity}</b>
                            <small>Đã đặt</small>
                          </span>
                          <span>
                            <b>{order.receivedQuantity}</b>
                            <small>Đã nhận</small>
                          </span>
                          <span>
                            <b>{order.remainingQuantity}</b>
                            <small>Còn lại</small>
                          </span>
                          <span>
                            <Badge
                              tone={orderStatus[order.status]?.tone || "gray"}
                            >
                              {orderStatus[order.status]?.label || order.status}
                            </Badge>
                          </span>
                        </span>
                      </summary>
                      <div className="actions">
                        <button
                          type="button"
                          className="btn sm ghost"
                          onClick={() => onCorrectReceipt(order.orderId)}
                        >
                          Sửa xác nhận nhận hàng
                        </button>
                      </div>
                      <div className="line-list">
                        {order.lines.map((line) => (
                          <div className="line-row" key={line.productId}>
                            <span>
                              <strong>{line.productName}</strong>
                              <small>
                                Đã nhận {line.receivedQuantity}/{line.quantity}{" "}
                                · lần cuối {date(order.lastReceivedAt)}
                              </small>
                            </span>
                            <span>
                              {Math.max(
                                line.quantity - line.receivedQuantity,
                                0,
                              )}
                              <small>còn lại</small>
                            </span>
                          </div>
                        ))}
                      </div>
                    </details>
                  ))}
                </div>
              ) : (
                <p className="muted">
                  {isFiltered
                    ? "Không có đơn phù hợp với bộ lọc."
                    : "Chưa có đợt nhận hàng nào trong tuần dự kiến này."}
                </p>
              )}
            </section>
          );
        })}
    </>
  );
}


function OrderDialog({
  editing,
  onClose,
}: {
  editing: Order | null;
  onClose: () => void;
}) {
  const products = useQuery({
    queryKey: ["products", "picker"],
    queryFn: fetchProducts,
  });
  const [search, setSearch] = useState("");
  const [week, setWeek] = useState(editing?.intendedPeriodId || monday());
  const [cart, setCart] = useState<Record<string, number>>(
    Object.fromEntries(editing?.items.map((item) => [item.productId, item.quantity]) || []),
  );
  const write = useWrite();
  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (products.data?.items || []).filter(
      (product) =>
        product.active &&
        !product.needsMigration &&
        (!term || product.name.toLowerCase().includes(term)),
    );
  }, [products.data, search]);
  const count = Object.values(cart).filter((value) => value > 0).length;
  const byId = new Map((products.data?.items || []).map((item) => [item.id, item]));
  const total = Object.entries(cart).reduce(
    (sum, [id, quantity]) => sum + (byId.get(id)?.price || 0) * quantity,
    0,
  );

  const setQuantity = (id: string, value: number) =>
    setCart((prev) => ({ ...prev, [id]: Math.max(0, value) }));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const items = Object.entries(cart)
      .filter(([, quantity]) => quantity > 0)
      .map(([productId, quantity]) => ({ productId, quantity }));
    write.mutate(
      {
        path: editing ? `/orders/${editing.id}` : "/orders",
        method: editing ? "PUT" : "POST",
        body: editing
          ? { items, version: editing.version }
          : { items, intendedPeriodId: week },
      },
      { onSuccess: onClose },
    );
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={editing ? "Sửa yêu cầu cấp hàng" : "Tạo yêu cầu cấp hàng"}
      wide
      footer={
        <div className="dialog-submit">
          <span>
            <strong>{count}</strong> sản phẩm
            <small>{money(total)}</small>
          </span>
          <button
            type="submit"
            form="order-form"
            className="btn primary"
            disabled={write.isPending || count === 0}
          >
            {editing ? "Lưu yêu cầu" : "Gửi yêu cầu"}
          </button>
        </div>
      }
    >
      <form id="order-form" onSubmit={submit}>
        <Field label="Tuần dự kiến">
          <input
            type="date"
            required
            disabled={!!editing}
            value={week}
            onChange={(event) => setWeek(event.target.value)}
          />
        </Field>
        <div className="search-box">
          <Icon name="search" size={18} />
          <input
            placeholder="Tìm sản phẩm"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            aria-label="Tìm sản phẩm"
          />
        </div>
        {products.error && <ErrorNotice error={products.error} />}
        {products.isPending && <p className="loading">Đang tải sản phẩm…</p>}
        <div className="picker-list">
          {visible.map((product) => {
            const quantity = cart[product.id] || 0;
            return (
              <div
                className={`picker-row${quantity ? " selected" : ""}`}
                key={product.id}
              >
                <div className="picker-main">
                  {product.image ? (
                    <img
                      className="picker-thumb"
                      src={product.image}
                      alt={product.name}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <span
                      className="picker-thumb placeholder"
                      aria-hidden="true"
                    >
                      <Icon name="inventory" size={16} />
                    </span>
                  )}
                  <div className="picker-copy">
                    <strong>{product.name}</strong>
                    <small>
                      {money(product.price)} · còn {product.stock ?? "—"}
                    </small>
                  </div>
                </div>
                <div className="stepper">
                  <button
                    type="button"
                    aria-label={`Giảm ${product.name}`}
                    onClick={() => setQuantity(product.id, quantity - 1)}
                    disabled={quantity === 0}
                  >
                    <Icon name="minus" size={16} />
                  </button>
                  <input
                    aria-label={`Số lượng ${product.name}`}
                    type="number"
                    min="0"
                    max={product.stock ?? undefined}
                    step="1"
                    value={quantity}
                    onChange={(event) =>
                      setQuantity(product.id, Number(event.target.value))
                    }
                  />
                  <button
                    type="button"
                    aria-label={`Tăng ${product.name}`}
                    onClick={() => setQuantity(product.id, quantity + 1)}
                    disabled={
                      product.stock != null && quantity >= product.stock
                    }
                  >
                    <Icon name="plus" size={16} />
                  </button>
                </div>
              </div>
            );
          })}
          {!products.isPending && !visible.length && (
            <p className="muted">Không tìm thấy sản phẩm phù hợp.</p>
          )}
        </div>
        <MutationStatus pending={write.isPending} error={write.error} />
      </form>
    </Dialog>
  );
}

function ReceiptDialog({
  orderId,
  onClose,
}: {
  orderId: string;
  onClose: () => void;
}) {
  const lookup = useQuery({
    queryKey: ["order", orderId],
    queryFn: () => api<Order>(`/orders/${orderId}`),
  });
  if (lookup.data)
    return <ReceiptForm order={lookup.data} onClose={onClose} />;
  return (
    <Dialog
      open
      onClose={onClose}
      title="Xác nhận hàng thực nhận"
      footer={
        <button type="button" className="btn" onClick={onClose}>
          Đóng
        </button>
      }
    >
      {lookup.error ? (
        <ErrorNotice error={lookup.error} />
      ) : (
        <p className="loading">Đang tải đơn…</p>
      )}
    </Dialog>
  );
}

function ReceiptForm({
  order,
  onClose,
}: {
  order: Order;
  onClose: () => void;
}) {
  const remaining = order.items.filter(
    (item) => item.quantity > item.receivedQuantity,
  );
  const [counts, setCounts] = useState<Record<string, number>>(
    Object.fromEntries(
      remaining.map((item) => [
        item.productId,
        item.quantity - item.receivedQuantity,
      ]),
    ),
  );
  const [when, setWhen] = useState(nowLocal());
  const write = useWrite();
  const receiving = Object.values(counts).reduce(
    (sum, value) => sum + value,
    0,
  );

  return (
    <Dialog
      open
      onClose={onClose}
      title="Xác nhận hàng thực nhận"
      footer={
        <div className="dialog-submit">
          <span>
            <strong>{receiving}</strong> sản phẩm
          </span>
          <button
            type="submit"
            form="receipt-form"
            className="btn primary"
            disabled={write.isPending || receiving === 0}
          >
            Ghi nhận
          </button>
        </div>
      }
    >
      <form
        id="receipt-form"
        onSubmit={(event) => {
          event.preventDefault();
          const items = remaining
            .map((item) => ({
              productId: item.productId,
              quantity: counts[item.productId] ?? 0,
            }))
            .filter((item) => item.quantity > 0);
          write.mutate(
            {
              path: `/orders/${order.id}/receipts`,
              body: {
                items,
                effectiveAt: effective(when),
                version: order.version,
              },
            },
            { onSuccess: onClose },
          );
        }}
      >
        <Field label="Thời điểm thực nhận (Việt Nam)">
          <input
            type="datetime-local"
            step="any"
            required
            value={when}
            max={nowLocal()}
            onChange={(event) => setWhen(event.target.value)}
          />
        </Field>
        <div className="picker-list">
          {remaining.map((item) => {
            const max = item.quantity - item.receivedQuantity;
            const value = counts[item.productId] ?? max;
            return (
              <div className="picker-row" key={item.productId}>
                <div className="picker-copy">
                  <strong>{item.productName}</strong>
                  <small>
                    Còn lại {max} · {money(item.price)}
                  </small>
                </div>
                <div className="stepper">
                  <button
                    type="button"
                    aria-label={`Giảm ${item.productName}`}
                    onClick={() =>
                      setCounts({
                        ...counts,
                        [item.productId]: Math.max(0, value - 1),
                      })
                    }
                    disabled={value === 0}
                  >
                    <Icon name="minus" size={16} />
                  </button>
                  <input
                    aria-label={`Thực nhận ${item.productName}`}
                    type="number"
                    min="0"
                    max={max}
                    step="1"
                    value={value}
                    onChange={(event) =>
                      setCounts({
                        ...counts,
                        [item.productId]: Math.min(
                          max,
                          Math.max(0, Number(event.target.value)),
                        ),
                      })
                    }
                  />
                  <button
                    type="button"
                    aria-label={`Tăng ${item.productName}`}
                    onClick={() =>
                      setCounts({
                        ...counts,
                        [item.productId]: Math.min(max, value + 1),
                      })
                    }
                    disabled={value >= max}
                  >
                    <Icon name="plus" size={16} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
        <MutationStatus pending={write.isPending} error={write.error} />
      </form>
    </Dialog>
  );
}

function ReceiptCorrectionDialog({
  orderId,
  onClose,
}: {
  orderId: string;
  onClose: () => void;
}) {
  const lookup = useQuery({
    queryKey: ["order", orderId],
    queryFn: () => api<Order>(`/orders/${orderId}`),
  });
  if (lookup.data)
    return <ReceiptCorrectionForm order={lookup.data} onClose={onClose} />;
  return (
    <Dialog
      open
      onClose={onClose}
      title="Sửa xác nhận nhận hàng"
      footer={
        <button type="button" className="btn" onClick={onClose}>
          Đóng
        </button>
      }
    >
      {lookup.error ? (
        <ErrorNotice error={lookup.error} />
      ) : (
        <p className="loading">Đang tải đơn…</p>
      )}
    </Dialog>
  );
}

function ReceiptCorrectionForm({
  order,
  onClose,
}: {
  order: Order;
  onClose: () => void;
}) {
  const query = useQuery({
    queryKey: ["order-receipts", order.id],
    queryFn: () =>
      api<{ items: Receipt[] }>(`/orders/${order.id}/receipts`),
  });
  const [picked, setPicked] = useState<string[] | null>(null);
  const [reason, setReason] = useState("");
  const write = useWrite();
  const items = query.data?.items || [];
  const active = items.filter((receipt) => !receipt.voided);
  const selected =
    picked ?? (active.length === 1 ? [active[0].id] : []);
  const selectedSet = new Set(selected);
  const allSelected =
    active.length > 0 && active.every((receipt) => selectedSet.has(receipt.id));
  const toggle = (id: string) =>
    setPicked(
      selected.includes(id)
        ? selected.filter((value) => value !== id)
        : [...selected, id],
    );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    write.mutate(
      {
        path: `/orders/${order.id}/receipts/corrections`,
        body: {
          receiptIds: selected,
          version: order.version,
          reason,
        },
      },
      { onSuccess: onClose },
    );
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Sửa xác nhận nhận hàng · ${order.memberName}`}
      wide
      footer={
        <div className="dialog-submit">
          <span>
            <strong>{selected.length}</strong> đợt đã chọn
          </span>
          <button
            type="submit"
            form="receipt-correction-form"
            className="btn primary"
            disabled={write.isPending || !selected.length || !reason.trim()}
          >
            Hoàn tác đã chọn
          </button>
        </div>
      }
    >
      <form id="receipt-correction-form" onSubmit={submit}>
        {query.error && <ErrorNotice error={query.error} />}
        {query.isPending && <p className="loading">Đang tải đợt nhận hàng…</p>}
        {!query.isPending && !items.length && (
          <p className="muted">Đơn này chưa có đợt nhận hàng nào.</p>
        )}
        {!!active.length && (
          <div className="actions">
            <button
              type="button"
              className="btn sm ghost"
              onClick={() =>
                setPicked(allSelected ? [] : active.map((item) => item.id))
              }
            >
              {allSelected ? "Bỏ chọn tất cả" : "Chọn tất cả đợt đang hiệu lực"}
            </button>
          </div>
        )}
        <div className="picker-list">
          {items.map((receipt) => (
            <label
              className={`picker-row${
                !receipt.voided && selectedSet.has(receipt.id) ? " selected" : ""
              }`}
              key={receipt.id}
            >
              <span className="picker-main">
                {!receipt.voided && (
                  <input
                    type="checkbox"
                    checked={selectedSet.has(receipt.id)}
                    onChange={() => toggle(receipt.id)}
                  />
                )}
                <span className="picker-copy">
                  <strong>{receipt.productName}</strong>
                  <small>
                    {date(receipt.effectiveAt)} · {receipt.quantity} sản phẩm ·{" "}
                    {money(receipt.price)}
                  </small>
                  {receipt.voided && (
                    <small>
                      Đã hoàn tác
                      {receipt.voidReason ? `: ${receipt.voidReason}` : ""}
                    </small>
                  )}
                </span>
              </span>
              {receipt.voided && <Badge tone="gray">Đã hoàn tác</Badge>}
            </label>
          ))}
        </div>
        <Field label="Lý do hoàn tác">
          <textarea
            required
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Ví dụ: bấm nhầm xác nhận đã nhận, thực tế chưa nhận hàng"
          />
        </Field>
        <p className="fine-print">
          Hoàn tác sẽ trả hàng về kho trung tâm, giảm số đã nhận của đơn và ghi
          lịch sử. Không thể hoàn tác đợt hàng đã dùng trong báo cáo đang hiệu
          lực; hãy xử lý báo cáo trước.
        </p>
        <MutationStatus pending={write.isPending} error={write.error} />
      </form>
    </Dialog>
  );
}
