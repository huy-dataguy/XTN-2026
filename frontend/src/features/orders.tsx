import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../shared/api";
import { useGiftsEnabled } from "../shared/features";
import type {
  GiftItem,
  Group,
  Order,
  OrderReceiptLog,
  OrderStatKpiCheck,
  OrderStatistics,
  OrderWeek,
  Page,
  Product,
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
  nowLocal,
  orderStatus,
  shortDate,
  today,
  useOffset,
  useWrite,
} from "../shared/ui";

const fetchProducts = () => api<Page<Product>>("/products?limit=200");

const rangeLabel = (from: string, to: string) =>
  `${shortDate(`${from}T00:00:00+07:00`)} – ${shortDate(
    `${to}T00:00:00+07:00`,
  )}`;
const orderWindowLabel = (key: string) =>
  rangeLabel(addDays(key, -2), addDays(key, 4));
const fetchOrderWeeks = () =>
  api<{ items: OrderWeek[] }>("/order-weeks");
const configuredWeekLabel = (week: OrderWeek) =>
  `Tuần ${week.weekNumber} · ${rangeLabel(week.startDate, week.endDate)}`;
const configuredWeekOption = (week: OrderWeek) =>
  `Tuần ${week.weekNumber} (${rangeLabel(week.startDate, week.endDate)})`;
const findCurrentWeek = (weeks: OrderWeek[]) => {
  const current = today();
  return (
    weeks.find(
      (week) => week.startDate <= current && week.endDate >= current,
    ) ||
    (weeks.length
      ? current < weeks[0].startDate
        ? weeks[0]
        : weeks[weeks.length - 1]
      : null)
  );
};
const findPreferredOpenWeek = (weeks: OrderWeek[]) => {
  const current = today();
  return (
    weeks.find(
      (week) => week.startDate <= current && week.endDate >= current,
    ) ||
    weeks.find((week) => week.startDate > current) ||
    weeks[weeks.length - 1] ||
    null
  );
};
const selectedWeeksLabel = (fromWeek: OrderWeek, toWeek: OrderWeek) =>
  fromWeek.id === toWeek.id
    ? configuredWeekLabel(fromWeek)
    : `Tuần ${fromWeek.weekNumber} – Tuần ${toWeek.weekNumber} · ${rangeLabel(
        fromWeek.startDate,
        toWeek.endDate,
      )}`;
const orderWeekChip = (order: Order) =>
  order.orderWeekNumber != null
    ? `Tuần ${order.orderWeekNumber}${
        order.orderWeekStart && order.orderWeekEnd
          ? ` · ${rangeLabel(order.orderWeekStart, order.orderWeekEnd)}`
          : ""
      }`
    : `Tuần ${order.intendedPeriodId}`;
const statWeekTitle = (week: {
  weekNumber: number | null;
  periodId: string;
}) =>
  week.weekNumber != null
    ? `Tuần ${week.weekNumber}`
    : `Tuần đặt ${week.periodId}`;
const statWeekRange = (week: {
  weekNumber: number | null;
  weekStartDate: string | null;
  weekEndDate: string | null;
  periodId: string;
}) =>
  week.weekStartDate && week.weekEndDate
    ? rangeLabel(week.weekStartDate, week.weekEndDate)
    : orderWindowLabel(week.periodId);
const statWeekCsv = (week: {
  weekNumber?: number | null;
  periodId: string;
}) =>
  week.weekNumber != null
    ? `Tuần ${week.weekNumber} (${week.periodId})`
    : week.periodId;

type OrderStageView = "pending" | "preparing" | "delivering";
type OrderStatsView =
  | "received"
  | "missing"
  | "kpi"
  | "summary"
  | "unreceived"
  | "gifts";
type OrdersView = OrderStageView | Exclude<OrderStatsView, "unreceived"> | "logs";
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
  const [shortClosingId, setShortClosingId] = useState<string | null>(null);
  const [correctingId, setCorrectingId] = useState<string | null>(null);
  const [canceling, setCanceling] = useState<Order | null>(null);
  const [deleting, setDeleting] = useState<Order | null>(null);
  const [view, setView] = useState<OrdersView>("pending");
  const [filterOpen, setFilterOpen] = useState(false);
  const isAdmin = user.role === "ADMIN";
  const giftsEnabled = useGiftsEnabled();
  const [weekSelection, setWeekSelection] = useState<{
    fromId: string;
    toId: string;
  } | null | undefined>(isAdmin ? undefined : null);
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
  const weeksQuery = useQuery({
    queryKey: ["order-weeks"],
    queryFn: fetchOrderWeeks,
  });
  const receiptLogsExistQuery = useQuery({
    queryKey: ["order-receipt-logs-exists"],
    queryFn: () =>
      api<{ items: OrderReceiptLog[]; total: number }>(
        "/orders/receipt-logs?limit=1&offset=0",
      ),
    enabled: isAdmin,
  });
  const hasReceiptLogs = (receiptLogsExistQuery.data?.total || 0) > 0;
  const orderWeeks = weeksQuery.data?.items || [];
  const currentWeek = findCurrentWeek(orderWeeks) || orderWeeks[0] || null;
  const effectiveWeekSelection =
    weekSelection === undefined
      ? currentWeek
        ? { fromId: currentWeek.id, toId: currentWeek.id }
        : null
      : weekSelection;
  const fromWeek = effectiveWeekSelection
    ? orderWeeks.find((week) => week.id === effectiveWeekSelection.fromId) ||
      null
    : null;
  const toWeek = effectiveWeekSelection
    ? orderWeeks.find((week) => week.id === effectiveWeekSelection.toId) ||
      null
    : null;
  const hasWeekFilter = !!(fromWeek && toWeek);
  const query = useQuery({
    queryKey: [
      "orders",
      offset,
      stage ?? null,
      fromWeek?.startDate || null,
      toWeek?.startDate || null,
      orderSearchTerm || null,
      !isAdmin,
    ],
    enabled: !isAdmin || !!stage,
    queryFn: () => {
      const params = new URLSearchParams({ offset: String(offset) });
      if (stage) params.set("stage", stage);
      if (orderSearchTerm) params.set("search", orderSearchTerm);
      if (fromWeek && toWeek) {
        params.set("orderWeekFrom", fromWeek.startDate);
        params.set("orderWeekTo", toWeek.startDate);
      }
      if (!isAdmin) params.set("includeReceived", "true");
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
  const updateWeekSelection = (patch: Partial<{ fromId: string; toId: string }>) => {
    setOffset(0);
    const base =
      effectiveWeekSelection ||
      (fromWeek && toWeek
        ? { fromId: fromWeek.id, toId: toWeek.id }
        : orderWeeks.length
          ? { fromId: orderWeeks[0].id, toId: orderWeeks[0].id }
          : { fromId: "", toId: "" });
    const next = { ...base, ...patch };
    const nextFrom = orderWeeks.find((week) => week.id === next.fromId);
    const nextTo = orderWeeks.find((week) => week.id === next.toId);
    if (nextFrom && nextTo && nextFrom.startDate > nextTo.startDate) {
      if (patch.fromId) next.toId = next.fromId;
      else next.fromId = next.toId;
    }
    setWeekSelection(next);
  };
  const selectCurrentWeek = () => {
    if (!orderWeeks.length) return;
    const current = findCurrentWeek(orderWeeks) || orderWeeks[0];
    setOffset(0);
    setWeekSelection({ fromId: current.id, toId: current.id });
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
              ...(giftsEnabled
                ? [{ value: "gifts" as const, label: "Quà tặng kèm" }]
                : []),
              ...(hasReceiptLogs
                ? [
                    {
                      value: "logs" as const,
                      label: "Lịch sử sửa xác nhận",
                    },
                  ]
                : []),
            ]}
          />
        </div>
      )}

      {isAdmin && view !== "logs" && hasWeekFilter && fromWeek && toWeek && (
        <div className="toolbar">
          <small className="muted">
            {selectedWeeksLabel(fromWeek, toWeek)}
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
              <OrderWeekPicker
                weeks={orderWeeks}
                fromId={effectiveWeekSelection?.fromId || fromWeek.id}
                toId={effectiveWeekSelection?.toId || toWeek.id}
                setFrom={(value) => updateWeekSelection({ fromId: value })}
                setTo={(value) => updateWeekSelection({ toId: value })}
                onCurrent={selectCurrentWeek}
              />
            )}
          </div>
        </div>
      )}

      {isAdmin &&
        view !== "logs" &&
        !isStageView(view) &&
        fromWeek &&
        toWeek && (
          <OrderStatisticsPanel
            tab={view}
            fromWeek={fromWeek}
            toWeek={toWeek}
            onReceive={setReceivingId}
            onShortClose={setShortClosingId}
            onCorrectReceipt={setCorrectingId}
          />
        )}

      {isAdmin && view === "logs" && <OrderReceiptLogsPanel />}

      {(!isAdmin || isStageView(view)) && (
        <>
          {!isAdmin && (
            <div className="toolbar">
              <small className="muted">
                {fromWeek && toWeek
                  ? `Đơn đã đặt · ${selectedWeeksLabel(fromWeek, toWeek)}`
                  : "Tất cả đơn đã đặt"}
              </small>
              <div className="toolbar-filters">
                <select
                  className="toolbar-select"
                  aria-label="Lọc theo tuần đặt"
                  value={fromWeek ? fromWeek.id : "ALL"}
                  onChange={(event) => {
                    setOffset(0);
                    const value = event.target.value;
                    setWeekSelection(
                      value === "ALL" ? null : { fromId: value, toId: value },
                    );
                  }}
                >
                  <option value="ALL">Tất cả tuần</option>
                  {orderWeeks.map((week) => (
                    <option key={week.id} value={week.id}>
                      {configuredWeekOption(week)}
                    </option>
                  ))}
                </select>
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
              : hasWeekFilter
                ? isAdmin && isStageView(view)
                  ? `Không có đơn ${stageLabels[view]} trong tuần đã chọn`
                  : "Không có đơn trong tuần đã chọn"
                : "Không có đơn đang xử lý"
          }
          description={
            isAdmin && isStageView(view) && orderSearchTerm
              ? "Thử tên khách khác hoặc xoá ô tìm kiếm."
              : hasWeekFilter
                ? isAdmin
                  ? "Bấm “Bộ lọc” để chọn tuần khác."
                  : "Đổi tuần hoặc chọn “Tất cả tuần” để xem các đơn khác."
                : user.role === "DISTRIBUTOR"
                  ? "Tạo yêu cầu đầu tiên để giữ hàng từ kho trung tâm; các đơn đã đặt sẽ hiện lại theo tuần."
                  : "Yêu cầu từ thành viên sẽ xuất hiện tại đây; đơn đã nhận đủ được ẩn khỏi danh sách."
          }
          action={
            hasWeekFilter ? (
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
                    setWeekSelection(null);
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
            giftsEnabled={giftsEnabled}
            onReceive={() => setReceivingId(order.id)}
            onShortClose={() => setShortClosingId(order.id)}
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
          giftsEnabled={giftsEnabled}
          onClose={() => {
            setCreating(false);
            setEditing(null);
          }}
        />
      )}

      <ConfirmDialog
        open={!!canceling}
        title="Hủy phần chưa nhận?"
        description="Phần hàng chưa thực nhận sẽ được trả lại kho. Nếu khách đã nhận một phần và chấp nhận nhận thiếu, hãy dùng “Chốt nhận thiếu” thay vì hủy đơn. Thao tác này không thể hoàn tác."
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

      {shortClosingId && (
        <ShortCloseDialog
          orderId={shortClosingId}
          onClose={() => setShortClosingId(null)}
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
  giftsEnabled,
  onReceive,
  onShortClose,
  onEdit,
  onUndoReceipts,
  onCancel,
  onDelete,
}: {
  order: Order;
  isAdmin: boolean;
  giftsEnabled: boolean;
  onReceive: () => void;
  onShortClose: () => void;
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
  const giftQuantity = (order.gifts || []).reduce(
    (sum, gift) => sum + gift.quantity,
    0,
  );
  const hasGifts = giftsEnabled && (order.gifts || []).length > 0;
  const detailLabel = order.items.length
    ? "Chi tiết sản phẩm"
    : hasGifts
      ? "Chi tiết quà tặng kèm"
      : "Chi tiết đơn";

  return (
    <article className="order-card">
      <div className="order-top">
        <div>
          <Badge tone={status.tone}>{status.label}</Badge>
          {packed && <Badge tone="green">Đã đóng gói</Badge>}
          <span className="period-chip">{orderWeekChip(order)}</span>
        </div>
        <span className="order-date">{date(order.createdAt)}</span>
      </div>
      <div className="order-main">
        <div>
          <h2>{isAdmin ? order.memberName : "Yêu cầu cấp hàng"}</h2>
          <p>
            {order.items.length} sản phẩm · đặt {requested} · thực nhận{" "}
            {received}
            {giftsEnabled && giftQuantity > 0
              ? ` · ${giftQuantity} quà tặng kèm`
              : ""}
          </p>
        </div>
        <div className="order-amounts">
          <strong className="order-total">{money(order.totalAmount)}</strong>
          <small>Giá trị đặt</small>
          {order.receivedAmount != null && received > 0 && (
            <small>Thực nhận {money(order.receivedAmount)}</small>
          )}
        </div>
      </div>

      <details className="order-details">
        <summary>
          {detailLabel} <Icon name="down" size={16} />
        </summary>
        {order.items.length > 0 ? (
          <div className="line-list">
            {order.items.map((item) => (
              <div className="line-row" key={item.productId}>
                <span>
                  <strong>{item.productName}</strong>
                  <small>{money(item.price)} / sản phẩm</small>
                </span>
                <span>
                  <strong>{item.receivedQuantity}/{item.quantity}</strong>
                  <small>thực nhận / đặt</small>
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted">
            {hasGifts
              ? "Đơn chỉ có quà tặng kèm, không có sản phẩm."
              : "Đơn không có sản phẩm."}
          </p>
        )}
        {hasGifts && (
          <>
            <p className="gift-subhead">
              <Icon name="gift" size={15} /> Quà tặng kèm
            </p>
            <div className="line-list">
              {(order.gifts || []).map((gift) => (
                <div
                  className="line-row"
                  key={`${gift.giftItemId || "custom"}:${gift.giftName}`}
                >
                  <span>
                    <strong>{gift.giftName}</strong>
                    <small>
                      {gift.giftItemId ? "Quà trong danh mục" : "Quà tự tạo"}
                    </small>
                  </span>
                  <span>
                    × {gift.quantity}
                    <small>kèm đơn</small>
                  </span>
                </div>
              ))}
            </div>
          </>
        )}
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
              {order.status === "PARTIALLY_RECEIVED"
                ? "Xác nhận nhận bù"
                : "Xác nhận nhận hàng"}
            </button>
          )}
        {isAdmin && order.status === "PARTIALLY_RECEIVED" && (
          <button type="button" className="btn sm" onClick={onShortClose}>
            Chốt nhận thiếu
          </button>
        )}
        {["RECEIVED", "PARTIALLY_RECEIVED", "RECEIVED_SHORT"].includes(
          order.status,
        ) && (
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
          {orderWeekChip(order)} · {order.items.length} sản phẩm ·{" "}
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
            statWeekCsv(week),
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
      lines.push(
        [statWeekCsv(week), member.memberName, member.group].map(csvCell),
      );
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
            statWeekCsv(week),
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
      "Tuần đặt hàng",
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
            statWeekCsv(week),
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
  weeks: {
    periodId: string;
    weekNumber?: number | null;
    rows: OrderStatKpiCheck[];
  }[],
) {
  const lines = [
    [
      "Tuần",
      "Thành viên",
      "Ban",
      "Đơn",
      "Chờ duyệt",
      "Giá trị thực nhận",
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
          statWeekCsv(week),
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

function downloadGiftSummary(
  data: OrderStatistics,
  weeks: {
    periodId: string;
    weekNumber?: number | null;
    gifts: OrderStatistics["weeks"][number]["gifts"];
  }[],
) {
  const lines = [
    [
      "Tuần",
      "Quà tặng kèm",
      "Nguồn",
      "Thành viên",
      "Ban",
      "Số lượng đặt",
      "Số đơn",
    ].map(csvCell),
  ];
  for (const week of weeks)
    for (const gift of week.gifts || [])
      for (const member of gift.members)
        lines.push(
          [
            statWeekCsv(week),
            gift.giftName,
            gift.custom ? "Tự tạo" : "Danh mục",
            member.memberName,
            member.group,
            member.quantity,
            member.orders,
          ].map(csvCell),
        );
  const blob = new Blob(
    [`\uFEFF${lines.map((row) => row.join(",")).join("\n")}`],
    { type: "text/csv;charset=utf-8" },
  );
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `qua-tang-kem-${data.from}-${data.to}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

function OrderWeekPicker({
  weeks,
  fromId,
  toId,
  setFrom,
  setTo,
  onCurrent,
}: {
  weeks: OrderWeek[];
  fromId: string;
  toId: string;
  setFrom: (value: string) => void;
  setTo: (value: string) => void;
  onCurrent: () => void;
}) {
  return (
    <div className="week-picker">
      <select
        className="toolbar-select"
        aria-label="Từ tuần"
        value={fromId}
        onChange={(event) => {
          if (event.target.value) setFrom(event.target.value);
        }}
      >
        {weeks.map((week) => (
          <option key={week.id} value={week.id}>
            {configuredWeekOption(week)}
          </option>
        ))}
      </select>
      <span className="range-dash">–</span>
      <select
        className="toolbar-select"
        aria-label="Đến tuần"
        value={toId}
        onChange={(event) => {
          if (event.target.value) setTo(event.target.value);
        }}
      >
        {weeks.map((week) => (
          <option key={week.id} value={week.id}>
            {configuredWeekOption(week)}
          </option>
        ))}
      </select>
      <button type="button" className="btn sm" onClick={onCurrent}>
        Tuần này
      </button>
    </div>
  );
}

function OrderStatisticsPanel({
  tab,
  fromWeek,
  toWeek,
  onReceive,
  onShortClose,
  onCorrectReceipt,
}: {
  tab: OrderStatsView;
  fromWeek: OrderWeek;
  toWeek: OrderWeek;
  onReceive: (orderId: string) => void;
  onShortClose: (orderId: string) => void;
  onCorrectReceipt: (orderId: string) => void;
}) {
  const [onlyBelow, setOnlyBelow] = useState(true);
  const [banFilter, setBanFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const query = useQuery({
    queryKey: ["order-statistics", fromWeek.startDate, toWeek.startDate],
    queryFn: () =>
      api<OrderStatistics>(
        `/orders/statistics?from=${fromWeek.startDate}&to=${toWeek.startDate}`,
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
      for (const gift of week.gifts || [])
        for (const member of gift.members)
          if (member.group) names.add(member.group);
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
  const receivedShortClosedTotal = receivedViewWeeks.reduce(
    (sum, week) =>
      sum +
      week.receivedOrders.filter((order) => order.status === "RECEIVED_SHORT")
        .length,
    0,
  );
  const giftViewWeeks = data
    ? data.weeks.map((week) => ({
        ...week,
        gifts: (week.gifts || [])
          .map((gift) => {
            const giftMatches =
              !!term && gift.giftName.toLowerCase().includes(term);
            const members = gift.members.filter(
              (member) =>
                inBan(member.group) &&
                (!term ||
                  giftMatches ||
                  member.memberName.toLowerCase().includes(term) ||
                  (member.group || "").toLowerCase().includes(term)),
            );
            return {
              ...gift,
              members,
              quantity: members.reduce(
                (sum, member) => sum + member.quantity,
                0,
              ),
              orders: members.reduce((sum, member) => sum + member.orders, 0),
            };
          })
          .filter((gift) => gift.members.length > 0),
      }))
    : [];
  const giftQuantityTotal = giftViewWeeks.reduce(
    (sum, week) =>
      sum + week.gifts.reduce((weekSum, gift) => weekSum + gift.quantity, 0),
    0,
  );
  const giftTypesTotal = new Set(
    giftViewWeeks.flatMap((week) => week.gifts.map((gift) => gift.giftName)),
  ).size;
  const giftMembersTotal = new Set(
    giftViewWeeks.flatMap((week) =>
      week.gifts.flatMap((gift) =>
        gift.members.map((member) => member.memberId),
      ),
    ),
  ).size;
  const giftWeeksTotal = giftViewWeeks.filter(
    (week) => week.gifts.length > 0,
  ).length;
  const giftRowsTotal = giftViewWeeks.reduce(
    (sum, week) => sum + week.gifts.length,
    0,
  );
  const kpiChecks = (data?.kpiRangeChecks || []).filter(
    (check) =>
      inBan(check.group) &&
      (!term ||
        check.memberName.toLowerCase().includes(term) ||
        (check.group || "").toLowerCase().includes(term)),
  );
  const kpiRows = kpiChecks.filter(
    (check) => !onlyBelow || check.belowKpi,
  );
  const kpiOrderedTotal = kpiChecks.length;
  const kpiBelowTotal = kpiChecks.filter((check) => check.belowKpi).length;
  const kpiNoKpiTotal = kpiChecks.filter(
    (check) => check.targetRevenue == null,
  ).length;
  const kpiGapTotal = kpiChecks.reduce(
    (sum, check) =>
      sum +
      (check.belowKpi && check.targetRevenue != null
        ? check.targetRevenue - check.amount
        : 0),
    0,
  );
  const kpiExportWeeks = data
    ? [
        {
          periodId: selectedWeeksLabel(fromWeek, toWeek),
          rows: kpiRows,
        },
      ]
    : [];
  const tabTitle =
    tab === "summary"
      ? "Đơn đã duyệt cần lấy"
      : tab === "missing"
        ? "Thành viên chưa đặt hàng"
        : tab === "kpi"
          ? "Kiểm tra KPI đặt hàng"
          : tab === "received"
            ? "Khách đã nhận hàng"
            : tab === "gifts"
              ? "Tổng kết quà tặng kèm theo tuần"
              : "Khách chưa nhận hàng";
  return (
    <>
      <section className="panel">
        <div className="section-head">
          <div>
            <h2>{tabTitle}</h2>
            {data && (
              <small>
                {selectedWeeksLabel(fromWeek, toWeek)} · cập nhật{" "}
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
                      : tab === "gifts"
                        ? "Lọc theo quà hoặc thành viên"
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
                  Chỉ tính đơn đã duyệt (gồm đã duyệt, nhận thiếu chờ bù, nhận
                  đủ, chốt nhận thiếu); đơn chờ duyệt chưa được tính. KPI tính
                  theo giá trị hàng thực nhận (số lượng thực nhận × giá đơn).
                  Nhiều đơn được cộng gộp trước khi so KPI. Ưu tiên mục tiêu
                  riêng của thành viên, sau đó mới dùng KPI chung; KPI của
                  khoảng nhiều tuần là tổng KPI các tuần.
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
            ) : tab === "gifts" ? (
              <>
                <div className="stat-grid">
                  <StatCard
                    label="Tổng quà tặng kèm"
                    value={`${giftQuantityTotal} món`}
                    icon="gift"
                    tone="green"
                  />
                  <StatCard
                    label="Loại quà tặng"
                    value={`${giftTypesTotal} loại`}
                    icon="inventory"
                    tone="blue"
                  />
                  <StatCard
                    label="Thành viên đặt quà"
                    value={`${giftMembersTotal} người`}
                    icon="team"
                    tone="amber"
                  />
                  <StatCard
                    label="Tuần có quà"
                    value={`${giftWeeksTotal} tuần`}
                    icon="calendar"
                    tone="gray"
                  />
                </div>
                <p className="muted">
                  Tổng hợp riêng số lượng quà tặng kèm đã đặt theo từng tuần
                  đặt hàng. Tính đơn chưa hủy/từ chối và chưa ẩn, gồm cả đơn
                  chờ duyệt; quà tặng kèm không cộng vào giá trị đơn, KPI hay
                  doanh thu.
                  {isFiltered ? " Số liệu đang tính theo bộ lọc." : ""}
                </p>
                <div className="actions">
                  <button
                    type="button"
                    className="btn primary"
                    disabled={!giftRowsTotal}
                    onClick={() => data && downloadGiftSummary(data, giftViewWeeks)}
                  >
                    Xuất CSV quà tặng kèm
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
                    label="Đơn chốt nhận thiếu"
                    value={`${receivedShortClosedTotal} đơn`}
                    icon="alert"
                    tone="gray"
                  />
                </div>
                <p className="muted">
                  Đơn có ít nhất một đợt nhận hàng, nhóm theo tuần đặt hàng;
                  ngày nhận thực tế có thể ở tuần sau. Số lượng đã nhận là lũy
                  kế của đơn; đơn chốt nhận thiếu vẫn xem được số đặt và số
                  thực nhận.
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
                  Đơn đã duyệt nhưng chưa nhận đủ trong tuần đặt hàng; phần đã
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
                <h2>{statWeekTitle(week)}</h2>
                <small>{statWeekRange(week)}</small>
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
                  <h2>{statWeekTitle(week)}</h2>
                  <small>{statWeekRange(week)}</small>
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

      {tab === "kpi" && data && (
        <section className="panel">
          <div className="section-head">
            <div>
              <h2>KPI cả khoảng</h2>
              <small>
                {selectedWeeksLabel(fromWeek, toWeek)} · tổng{" "}
                {kpiChecks.length} thành viên
              </small>
            </div>
            <div className="metric-chips">
              <span>
                <strong>{kpiChecks.length}</strong> thành viên đặt
              </span>
              <span>
                <strong>{kpiBelowTotal}</strong> chưa đạt
              </span>
              {kpiNoKpiTotal > 0 && (
                <span>
                  <strong>{kpiNoKpiTotal}</strong> chưa có KPI
                </span>
              )}
            </div>
          </div>
          {kpiRows.length ? (
            <div className="line-list">
              {kpiRows.map((check) => {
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
                        <strong>Thực nhận {money(check.amount)}</strong>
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
                                <small>
                                  {order.weekNumber != null
                                    ? `Tuần ${order.weekNumber} · `
                                    : order.periodId
                                      ? `Tuần ${order.periodId} · `
                                      : ""}
                                  {date(order.createdAt)}
                                  {order.orderedAmount != null &&
                                  order.orderedAmount !== order.amount
                                    ? ` · đặt ${money(order.orderedAmount)}`
                                    : ""}
                                </small>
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
              {!kpiChecks.length
                ? "Chưa có thành viên nào đặt hàng trong khoảng đã chọn."
                : kpiChecks.every((check) => check.targetRevenue == null)
                  ? "Chưa cấu hình KPI cho khoảng này."
                  : "Tất cả thành viên đã đặt hàng đều đạt KPI."}
            </p>
          )}
        </section>
      )}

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
                  <h2>{statWeekTitle(week)}</h2>
                  <small>{statWeekRange(week)}</small>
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
                  <h2>{statWeekTitle(week)}</h2>
                  <small>{statWeekRange(week)}</small>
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
                        {order.status === "PARTIALLY_RECEIVED" && (
                          <button
                            type="button"
                            className="btn sm"
                            onClick={() => onShortClose(order.orderId)}
                          >
                            Chốt nhận thiếu
                          </button>
                        )}
                      </div>
                      <div className="line-list">
                        {order.lines.map((line) => (
                          <div className="line-row" key={line.productId}>
                            <span>
                              <strong>{line.productName}</strong>
                              <small>
                                Đặt {line.quantity} · thực nhận{" "}
                                {line.receivedQuantity}
                              </small>
                            </span>
                            <span>
                              {Math.max(
                                line.quantity - line.receivedQuantity,
                                0,
                              )}
                              <small>
                                {order.status === "RECEIVED_SHORT"
                                  ? "thiếu đã chốt"
                                  : "còn lại"}
                              </small>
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
                    : "Chưa có đợt nhận hàng nào trong tuần đặt hàng này."}
                </p>
              )}
            </section>
          );
        })}

      {tab === "gifts" &&
        giftViewWeeks.map((week) => {
          const weekGiftQuantity = week.gifts.reduce(
            (sum, gift) => sum + gift.quantity,
            0,
          );
          const weekGiftMembers = new Set(
            week.gifts.flatMap((gift) =>
              gift.members.map((member) => member.memberId),
            ),
          ).size;
          return (
            <section className="panel" key={week.periodId}>
              <div className="section-head">
                <div>
                  <h2>{statWeekTitle(week)}</h2>
                  <small>{statWeekRange(week)}</small>
                </div>
                <div className="metric-chips">
                  <span>
                    <strong>{weekGiftQuantity}</strong> quà tặng kèm
                  </span>
                  <span>
                    <strong>{week.gifts.length}</strong> loại quà
                  </span>
                  <span>
                    <strong>{weekGiftMembers}</strong> thành viên
                  </span>
                  {!isFiltered && (
                    <span>
                      <strong>{week.giftOrders}</strong> đơn có quà
                    </span>
                  )}
                </div>
              </div>
              {week.gifts.length ? (
                <div className="stock-list">
                  {week.gifts.map((gift) => (
                    <details
                      className="stats-product"
                      key={`${gift.giftItemId || "custom"}:${gift.giftName}`}
                    >
                      <summary>
                        <span className="stock-name">
                          <span
                            className="product-thumb placeholder"
                            aria-hidden="true"
                          >
                            <Icon name="gift" size={18} />
                          </span>
                          <span>
                            <strong>{gift.giftName}</strong>
                            <small>
                              {gift.custom ? "Quà tự tạo" : "Trong danh mục"} ·{" "}
                              {gift.members.length} thành viên · bấm để xem
                            </small>
                          </span>
                        </span>
                        <span className="stock-metrics">
                          <span>
                            <b>{gift.quantity}</b>
                            <small>Số lượng đặt</small>
                          </span>
                          <span>
                            <b>{gift.orders}</b>
                            <small>Đơn</small>
                          </span>
                          <span>
                            <b>{gift.members.length}</b>
                            <small>Thành viên</small>
                          </span>
                        </span>
                      </summary>
                      <div className="line-list">
                        {gift.members.map((member) => (
                          <div className="line-row" key={member.memberId}>
                            <span>
                              <strong>{member.memberName}</strong>
                              <small>
                                {member.group || "Chưa xếp ban"} ·{" "}
                                {member.orders} đơn
                              </small>
                            </span>
                            <span>
                              {member.quantity}
                              <small>đã đặt</small>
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
                    ? "Không có quà tặng kèm phù hợp với bộ lọc."
                    : "Chưa có quà tặng kèm nào được đặt trong tuần này."}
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
  giftsEnabled,
}: {
  editing: Order | null;
  onClose: () => void;
  giftsEnabled: boolean;
}) {
  const products = useQuery({
    queryKey: ["products", "picker"],
    queryFn: fetchProducts,
  });
  const weeksQuery = useQuery({
    queryKey: ["order-weeks"],
    queryFn: fetchOrderWeeks,
  });
  const orderWeeks = weeksQuery.data?.items || [];
  const openWeeks = orderWeeks.filter((week) => !week.locked);
  const reopenedWeeks = openWeeks.filter((week) => week.reopened);
  const [search, setSearch] = useState("");
  const [weekChoice, setWeekChoice] = useState("");
  const editingWeek = editing
    ? orderWeeks.find((week) => week.id === editing.orderWeekId) ||
      orderWeeks.find(
        (week) =>
          week.startDate === editing.orderWeekStart ||
          week.startDate === editing.intendedPeriodId,
      ) ||
      null
    : null;
  const fallbackWeek = findPreferredOpenWeek(openWeeks);
  const defaultSelectedWeek =
    editingWeek && !editingWeek.locked ? editingWeek : fallbackWeek || null;
  const selectableWeeks: OrderWeek[] = [];
  if (reopenedWeeks.length) {
    for (const week of [
      defaultSelectedWeek,
      ...reopenedWeeks,
      ...(editingWeek && !editingWeek.locked ? [editingWeek] : []),
    ]) {
      if (week && !selectableWeeks.some((item) => item.id === week.id))
        selectableWeeks.push(week);
    }
    selectableWeeks.sort((a, b) => a.weekNumber - b.weekNumber);
  }
  const chosenWeek =
    weekChoice && openWeeks.find((week) => week.id === weekChoice);
  const selectedWeek = chosenWeek || defaultSelectedWeek;
  const weekId = selectedWeek?.id ?? "";
  const [cart, setCart] = useState<Record<string, number>>(
    Object.fromEntries(editing?.items.map((item) => [item.productId, item.quantity]) || []),
  );
  const giftCatalog = useQuery({
    queryKey: ["gift-items", "picker"],
    queryFn: () => api<{ items: GiftItem[] }>("/gift-items"),
    enabled: giftsEnabled,
  });
  const [giftQuantities, setGiftQuantities] = useState<
    Record<string, number>
  >(() =>
    Object.fromEntries(
      (editing?.gifts || [])
        .filter((gift) => gift.giftItemId)
        .map((gift) => [gift.giftItemId as string, gift.quantity]),
    ),
  );
  const [legacyCustomGifts, setLegacyCustomGifts] = useState<
    { name: string; quantity: number }[]
  >(() =>
    (editing?.gifts || [])
      .filter((gift) => !gift.giftItemId)
      .map((gift) => ({ name: gift.giftName, quantity: gift.quantity })),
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
  const activeGiftItems = giftCatalog.data?.items || [];
  const activeGiftIds = new Set(activeGiftItems.map((item) => item.id));
  const existingGiftRows = (editing?.gifts || [])
    .filter((gift) => gift.giftItemId && !activeGiftIds.has(gift.giftItemId))
    .filter(
      (gift, index, list) =>
        list.findIndex((other) => other.giftItemId === gift.giftItemId) ===
        index,
    )
    .map((gift) => ({
      id: gift.giftItemId as string,
      name: gift.giftName,
      inactive: true,
    }));
  const allGiftRows = [
    ...activeGiftItems.map((item) => ({
      id: item.id,
      name: item.name,
      inactive: false,
    })),
    ...existingGiftRows,
  ];
  const giftQuantityTotal =
    allGiftRows.reduce(
      (sum, gift) => sum + (giftQuantities[gift.id] || 0),
      0,
    ) + legacyCustomGifts.reduce((sum, gift) => sum + gift.quantity, 0);

  const setQuantity = (id: string, value: number) =>
    setCart((prev) => ({ ...prev, [id]: Math.max(0, value) }));
  const setGiftQuantity = (id: string, value: number) =>
    setGiftQuantities((prev) => ({
      ...prev,
      [id]: Math.min(1000000, Math.max(0, Math.floor(value) || 0)),
    }));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const items = Object.entries(cart)
      .filter(([, quantity]) => quantity > 0)
      .map(([productId, quantity]) => ({ productId, quantity }));
    const gifts = giftsEnabled
      ? [
          ...allGiftRows
            .filter((gift) => (giftQuantities[gift.id] || 0) > 0)
            .map((gift) => ({
              giftItemId: gift.id,
              quantity: giftQuantities[gift.id],
            })),
          ...legacyCustomGifts
            .filter((gift) => gift.quantity > 0)
            .map((gift) => ({ giftName: gift.name, quantity: gift.quantity })),
        ]
      : undefined;
    write.mutate(
      {
        path: editing ? `/orders/${editing.id}` : "/orders",
        method: editing ? "PUT" : "POST",
        body: {
          items,
          orderWeekId: weekId,
          ...(giftsEnabled ? { gifts } : {}),
          ...(editing ? { version: editing.version } : {}),
        },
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
            {giftsEnabled && giftQuantityTotal > 0
              ? ` · ${giftQuantityTotal} quà tặng kèm`
              : ""}
            <small>
              {count === 0 && giftsEnabled && giftQuantityTotal > 0
                ? "Đơn chỉ có quà tặng kèm"
                : money(total)}
            </small>
          </span>
          <button
            type="submit"
            form="order-form"
            className="btn primary"
            disabled={
              write.isPending ||
              (count === 0 && !(giftsEnabled && giftQuantityTotal > 0)) ||
              !weekId
            }
          >
            {editing ? "Lưu yêu cầu" : "Gửi yêu cầu"}
          </button>
        </div>
      }
    >
      <form id="order-form" onSubmit={submit}>
        <Field label="Tuần đặt">
          {reopenedWeeks.length > 0 ? (
            <select
              aria-label="Tuần đặt hàng"
              value={selectedWeek?.id || ""}
              onChange={(event) => setWeekChoice(event.target.value)}
            >
              {selectableWeeks.map((week) => (
                <option key={week.id} value={week.id}>
                  {configuredWeekOption(week)}
                  {week.reopened ? " · Mở lại" : ""}
                </option>
              ))}
            </select>
          ) : (
            <input
              readOnly
              value={
                selectedWeek
                  ? configuredWeekOption(selectedWeek)
                  : "Không có tuần đang mở"
              }
              aria-label="Tuần đặt hàng"
            />
          )}
        </Field>
        {selectedWeek && (
          <p className="fine-print">
            {selectedWeek.reopened
              ? `Tuần ${configuredWeekLabel(selectedWeek)} đang được quản trị mở lại. Đơn sẽ được ghi vào tuần này.`
              : reopenedWeeks.length > 0
                ? `Hệ thống mặc định chọn tuần đang mở gần nhất; bạn có thể chọn tuần đang mở lại nếu cần đặt hoặc sửa đơn tuần cũ. Đơn được tính vào ${configuredWeekLabel(selectedWeek)} trên danh sách, thống kê, KPI và thi đua.`
                : `Hệ thống tự chọn tuần đang mở gần nhất. Đơn được tính vào ${configuredWeekLabel(selectedWeek)} trên danh sách, thống kê, KPI và thi đua.`}
          </p>
        )}
        {editingWeek?.locked && selectedWeek && (
          <p className="fine-print">
            Đơn đang thuộc {configuredWeekLabel(editingWeek)} đã khóa. Lưu thay
            đổi sẽ chuyển đơn sang {configuredWeekLabel(selectedWeek)} đang mở.
          </p>
        )}
        {!weeksQuery.isPending && orderWeeks.length > 0 && !openWeeks.length && (
          <p className="fine-print">
            Tất cả tuần đặt hàng đang bị khóa. Quản trị cần mở khóa một tuần
            trước khi đặt đơn.
          </p>
        )}
        {weeksQuery.error && <ErrorNotice error={weeksQuery.error} />}
        {weeksQuery.isPending && (
          <p className="loading">Đang tải cấu hình tuần…</p>
        )}
        {!weeksQuery.isPending && !orderWeeks.length && !weeksQuery.error && (
          <p className="fine-print">
            Chưa cấu hình tuần đặt hàng. Quản trị cần thêm tuần trong trang
            Cấu hình trước khi đặt đơn.
          </p>
        )}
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
        {giftsEnabled && (
          <section className="gift-order-section">
            <div className="gift-section-head">
              <h3>
                <Icon name="gift" size={17} /> Quà tặng kèm
              </h3>
              <small>
                Không tính vào giá trị đơn; chọn quà trong danh mục. Có thể gửi
                đơn chỉ gồm quà tặng kèm.
              </small>
            </div>
            {giftCatalog.error && <ErrorNotice error={giftCatalog.error} />}
            {giftCatalog.isPending && (
              <p className="loading">Đang tải danh mục quà tặng…</p>
            )}
            <div className="picker-list">
              {allGiftRows.map((gift) => {
                const quantity = giftQuantities[gift.id] || 0;
                return (
                  <div
                    className={`picker-row${quantity ? " selected" : ""}`}
                    key={gift.id}
                  >
                    <div className="picker-main">
                      <span
                        className="picker-thumb placeholder"
                        aria-hidden="true"
                      >
                        <Icon name="gift" size={16} />
                      </span>
                      <div className="picker-copy">
                        <strong>{gift.name}</strong>
                        <small>
                          {gift.inactive
                            ? "Không còn trong danh mục"
                            : "Quà tặng kèm trong danh mục"}
                        </small>
                      </div>
                    </div>
                    <div className="stepper">
                      <button
                        type="button"
                        aria-label={`Giảm ${gift.name}`}
                        onClick={() => setGiftQuantity(gift.id, quantity - 1)}
                        disabled={quantity === 0}
                      >
                        <Icon name="minus" size={16} />
                      </button>
                      <input
                        aria-label={`Số lượng quà ${gift.name}`}
                        type="number"
                        min="0"
                        max="1000000"
                        step="1"
                        value={quantity}
                        onChange={(event) =>
                          setGiftQuantity(gift.id, Number(event.target.value))
                        }
                      />
                      <button
                        type="button"
                        aria-label={`Tăng ${gift.name}`}
                        onClick={() => setGiftQuantity(gift.id, quantity + 1)}
                        disabled={quantity >= 1000000}
                      >
                        <Icon name="plus" size={16} />
                      </button>
                    </div>
                  </div>
                );
              })}
              {legacyCustomGifts.map((gift, index) => (
                <div
                  className="picker-row selected"
                  key={`${gift.name.toLowerCase()}-${index}`}
                >
                  <div className="picker-main">
                    <span
                      className="picker-thumb placeholder"
                      aria-hidden="true"
                    >
                      <Icon name="gift" size={16} />
                    </span>
                    <div className="picker-copy">
                      <strong>{gift.name}</strong>
                      <small>Quà tặng kèm đã tạo trước đây</small>
                    </div>
                  </div>
                  <div className="stepper">
                    <button
                      type="button"
                      aria-label={`Giảm ${gift.name}`}
                      onClick={() =>
                        setLegacyCustomGifts((prev) =>
                          prev.map((item, itemIndex) =>
                            itemIndex === index
                              ? {
                                  ...item,
                                  quantity: Math.max(0, item.quantity - 1),
                                }
                              : item,
                          ),
                        )
                      }
                      disabled={gift.quantity === 0}
                    >
                      <Icon name="minus" size={16} />
                    </button>
                    <input
                      aria-label={`Số lượng quà ${gift.name}`}
                      type="number"
                      min="0"
                      max="1000000"
                      step="1"
                      value={gift.quantity}
                      onChange={(event) => {
                        const value = Math.min(
                          1000000,
                          Math.max(0, Math.floor(Number(event.target.value)) || 0),
                        );
                        setLegacyCustomGifts((prev) =>
                          prev.map((item, itemIndex) =>
                            itemIndex === index
                              ? { ...item, quantity: value }
                              : item,
                          ),
                        );
                      }}
                    />
                    <button
                      type="button"
                      aria-label={`Tăng ${gift.name}`}
                      onClick={() =>
                        setLegacyCustomGifts((prev) =>
                          prev.map((item, itemIndex) =>
                            itemIndex === index
                              ? {
                                  ...item,
                                  quantity: Math.min(
                                    1000000,
                                    item.quantity + 1,
                                  ),
                                }
                              : item,
                          ),
                        )
                      }
                      disabled={gift.quantity >= 1000000}
                    >
                      <Icon name="plus" size={16} />
                    </button>
                    <button
                      type="button"
                      aria-label={`Xóa ${gift.name}`}
                      onClick={() =>
                        setLegacyCustomGifts((prev) =>
                          prev.filter((_, itemIndex) => itemIndex !== index),
                        )
                      }
                    >
                      <Icon name="close" size={15} />
                    </button>
                  </div>
                </div>
              ))}
              {giftCatalog.data &&
                !allGiftRows.length &&
                !legacyCustomGifts.length && (
                  <p className="muted">
                    Chưa có quà tặng kèm trong danh mục.
                  </p>
                )}
            </div>
          </section>
        )}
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
  const giftOnly = order.items.length === 0;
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
  const giftQuantity = (order.gifts || []).reduce(
    (sum, gift) => sum + gift.quantity,
    0,
  );

  const partial = order.status === "PARTIALLY_RECEIVED";
  return (
    <Dialog
      open
      onClose={onClose}
      title={
        giftOnly
          ? "Xác nhận đã giao quà tặng kèm"
          : partial
            ? "Xác nhận nhận bù"
            : "Xác nhận hàng thực nhận"
      }
      footer={
        <div className="dialog-submit">
          <span>
            {giftOnly ? (
              <>
                <strong>{giftQuantity}</strong> quà tặng kèm
              </>
            ) : (
              <>
                <strong>{receiving}</strong> sản phẩm
              </>
            )}
          </span>
          <button
            type="submit"
            form="receipt-form"
            className="btn primary"
            disabled={write.isPending || (!giftOnly && receiving === 0)}
          >
            {giftOnly ? "Xác nhận đã giao" : partial ? "Ghi nhận nhận bù" : "Ghi nhận"}
          </button>
        </div>
      }
    >
      <form
        id="receipt-form"
        onSubmit={(event) => {
          event.preventDefault();
          const items = giftOnly
            ? []
            : remaining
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
        {giftOnly ? (
          <>
            <p className="fine-print">
              Đơn chỉ có quà tặng kèm, không có sản phẩm cần nhập số lượng
              nhận. Xác nhận để đánh dấu đã giao quà cho khách.
            </p>
            <div className="line-list">
              {(order.gifts || []).map((gift) => (
                <div
                  className="line-row"
                  key={`${gift.giftItemId || "custom"}:${gift.giftName}`}
                >
                  <span>
                    <strong>{gift.giftName}</strong>
                    <small>
                      {gift.giftItemId ? "Quà trong danh mục" : "Quà tự tạo"}
                    </small>
                  </span>
                  <span>
                    × {gift.quantity}
                    <small>quà tặng kèm</small>
                  </span>
                </div>
              ))}
            </div>
          </>
        ) : (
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
        )}
        {!giftOnly && (
          <p className="fine-print">
            Nếu khách nhận thiếu và không nhận bù, giảm số thực nhận rồi ghi
            nhận; sau đó bấm “Chốt nhận thiếu” để chốt đơn theo số đã nhận.
          </p>
        )}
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
  const [counts, setCounts] = useState<Record<string, number>>(() =>
    Object.fromEntries(
      order.items.map((item) => [
        item.productId,
        item.receivedQuantity || 0,
      ]),
    ),
  );
  const [closeShort, setCloseShort] = useState(
    order.status === "RECEIVED_SHORT",
  );
  const [reason, setReason] = useState("");
  const [when, setWhen] = useState(nowLocal());
  const write = useWrite();
  const totalOrdered = order.items.reduce(
    (sum, item) => sum + item.quantity,
    0,
  );
  const totalReceived = order.items.reduce(
    (sum, item) => sum + (counts[item.productId] ?? 0),
    0,
  );
  const shortfall = totalOrdered - totalReceived;
  const hasIncrease = order.items.some(
    (item) =>
      (counts[item.productId] ?? 0) > (item.receivedQuantity || 0),
  );
  const canCloseShort = shortfall > 0 && totalReceived > 0;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    write.mutate(
      {
        path: `/orders/${order.id}/receipts/adjustments`,
        body: {
          items: order.items.map((item) => ({
            productId: item.productId,
            receivedQuantity:
              counts[item.productId] ?? item.receivedQuantity ?? 0,
          })),
          version: order.version,
          reason,
          closeShort: canCloseShort && closeShort,
          ...(hasIncrease ? { effectiveAt: effective(when) } : {}),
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
            Thực nhận mới: <strong>{totalReceived}</strong>/{totalOrdered} sản
            phẩm
          </span>
          <button
            type="submit"
            form="receipt-correction-form"
            className="btn primary"
            disabled={write.isPending || !reason.trim()}
          >
            Lưu sửa xác nhận
          </button>
        </div>
      }
    >
      <form id="receipt-correction-form" onSubmit={submit}>
        <div className="picker-list">
          {order.items.map((item) => {
            const value =
              counts[item.productId] ?? item.receivedQuantity ?? 0;
            return (
              <div className="picker-row" key={item.productId}>
                <div className="picker-copy">
                  <strong>{item.productName}</strong>
                  <small>
                    Đặt {item.quantity} · đã xác nhận{" "}
                    {item.receivedQuantity || 0} · {money(item.price)}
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
                    aria-label={`Thực nhận mới ${item.productName}`}
                    type="number"
                    min="0"
                    max={item.quantity}
                    step="1"
                    value={value}
                    onChange={(event) =>
                      setCounts({
                        ...counts,
                        [item.productId]: Math.min(
                          item.quantity,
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
                        [item.productId]: Math.min(item.quantity, value + 1),
                      })
                    }
                    disabled={value >= item.quantity}
                  >
                    <Icon name="plus" size={16} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
        {canCloseShort && (
          <label className="kpi-check-toggle">
            <input
              type="checkbox"
              checked={closeShort}
              onChange={(event) => setCloseShort(event.target.checked)}
            />
            Chốt nhận thiếu (không nhận bù phần còn thiếu {shortfall} sản phẩm)
          </label>
        )}
        {shortfall > 0 && totalReceived > 0 && !closeShort && (
          <p className="fine-print">
            Đơn sẽ ở trạng thái “Nhận thiếu · chờ bù”, phần còn thiếu vẫn được
            giữ chỗ và chưa tính doanh thu cho đến khi chốt đơn.
          </p>
        )}
        {shortfall > 0 && totalReceived > 0 && closeShort && (
          <p className="fine-print">
            Đơn sẽ chốt nhận thiếu theo {totalReceived} sản phẩm thực nhận; phần
            còn thiếu được trả lại kho và doanh thu tính theo số thực nhận.
          </p>
        )}
        {shortfall === 0 && (
          <p className="fine-print">
            Đơn sẽ được ghi nhận đủ và tính doanh thu theo toàn bộ sản phẩm.
          </p>
        )}
        {totalReceived === 0 && (
          <p className="fine-print">
            Sẽ hoàn tác toàn bộ xác nhận; đơn trở lại trạng thái đã duyệt và
            giữ chỗ phần hàng chưa nhận.
          </p>
        )}
        {hasIncrease && (
          <Field label="Thời điểm nhận bổ sung (Việt Nam)">
            <input
              type="datetime-local"
              step="any"
              required
              value={when}
              max={nowLocal()}
              onChange={(event) => setWhen(event.target.value)}
            />
          </Field>
        )}
        <Field label="Lý do sửa xác nhận">
          <textarea
            required
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Ví dụ: bấm nhầm xác nhận đủ, khách thực nhận thiếu 2 sản phẩm"
          />
        </Field>
        <p className="fine-print">
          Thao tác trả lại kho phần chênh lệch và ghi log hiển thị ở tab “Lịch
          sử sửa xác nhận” cho tất cả chủ cửa hàng.
        </p>
        <MutationStatus pending={write.isPending} error={write.error} />
      </form>
    </Dialog>
  );
}

function ShortCloseDialog({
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
    return <ShortCloseForm order={lookup.data} onClose={onClose} />;
  return (
    <Dialog
      open
      onClose={onClose}
      title="Chốt nhận thiếu"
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

function ShortCloseForm({
  order,
  onClose,
}: {
  order: Order;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const write = useWrite();
  const received = order.items.reduce(
    (sum, item) => sum + (item.receivedQuantity || 0),
    0,
  );
  const ordered = order.items.reduce((sum, item) => sum + item.quantity, 0);
  const remaining = Math.max(ordered - received, 0);
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Chốt nhận thiếu · ${order.memberName}`}
      footer={
        <div className="dialog-submit">
          <span>
            Còn thiếu <strong>{remaining}</strong> sản phẩm
          </span>
          <button
            type="submit"
            form="short-close-form"
            className="btn primary"
            disabled={write.isPending || !reason.trim()}
          >
            Chốt nhận thiếu
          </button>
        </div>
      }
    >
      <form
        id="short-close-form"
        onSubmit={(event) => {
          event.preventDefault();
          write.mutate(
            {
              path: `/orders/${order.id}/short-close`,
              body: { version: order.version, reason },
            },
            { onSuccess: onClose },
          );
        }}
      >
        <p className="fine-print">
          Đơn đã nhận {received}/{ordered} sản phẩm. Chốt nhận thiếu sẽ trả lại
          kho {remaining} sản phẩm chưa nhận, đưa đơn ra khỏi danh sách chờ
          nhận và tính doanh thu theo {received} sản phẩm thực nhận. Có thể sửa
          lại xác nhận sau nếu cần.
        </p>
        <div className="line-list">
          {order.items.map((item) => (
            <div className="line-row" key={item.productId}>
              <span>
                <strong>{item.productName}</strong>
                <small>
                  Đặt {item.quantity} · thực nhận {item.receivedQuantity || 0}
                </small>
              </span>
              <span>
                {Math.max(item.quantity - (item.receivedQuantity || 0), 0)}
                <small>thiếu</small>
              </span>
            </div>
          ))}
        </div>
        <Field label="Lý do chốt nhận thiếu">
          <textarea
            required
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Ví dụ: khách chấp nhận nhận thiếu, không nhận bù"
          />
        </Field>
        <MutationStatus pending={write.isPending} error={write.error} />
      </form>
    </Dialog>
  );
}

const receiptLogActionLabels: Record<OrderReceiptLog["action"], string> = {
  ADJUST_RECEIPT: "Sửa xác nhận",
  SHORT_CLOSE: "Chốt nhận thiếu",
  VOID_RECEIPT: "Hoàn tác đợt nhận",
};

function OrderReceiptLogsPanel() {
  const [offset, setOffset] = useOffset();
  const query = useQuery({
    queryKey: ["order-receipt-logs", offset],
    queryFn: () =>
      api<{
        items: OrderReceiptLog[];
        total: number;
        hasMore: boolean;
        offset: number;
        limit: number;
      }>(`/orders/receipt-logs?limit=50&offset=${offset}`),
  });
  const data = query.data;
  return (
    <>
      <section className="panel">
        <div className="section-head">
          <div>
            <h2>Lịch sử sửa xác nhận đơn hàng</h2>
            <small>
              Lưu mọi thay đổi xác nhận nhận hàng, chốt nhận thiếu và hoàn tác
              đợt nhận; tất cả chủ cửa hàng đều xem được.
            </small>
          </div>
          {data && (
            <Badge tone="amber">{data.total} lần sửa</Badge>
          )}
        </div>
        {query.error && <ErrorNotice error={query.error} />}
        {query.isPending && <p className="loading">Đang tải lịch sử…</p>}
        {data && !data.items.length && (
          <p className="muted">Chưa có lần sửa xác nhận nào.</p>
        )}
      </section>
      <div className="card-list">
        {data?.items.map((log) => {
          const beforeStatus = orderStatus[log.before.status] || {
            label: log.before.status,
            tone: "gray" as const,
          };
          const afterStatus = orderStatus[log.after.status] || {
            label: log.after.status,
            tone: "gray" as const,
          };
          const changedItems = log.after.items.filter((item) => {
            const previous = log.before.items.find(
              (candidate) => candidate.productId === item.productId,
            );
            return (
              !previous ||
              previous.receivedQuantity !== item.receivedQuantity
            );
          });
          return (
            <article className="order-card" key={log.id}>
              <div className="order-top">
                <div>
                  <Badge tone="amber">
                    {receiptLogActionLabels[log.action] || log.action}
                  </Badge>
                  <span className="period-chip">
                    {log.orderWeekNumber != null
                      ? `Tuần ${log.orderWeekNumber}`
                      : "Đơn cũ"}
                  </span>
                </div>
                <span className="order-date">{date(log.createdAt)}</span>
              </div>
              <div className="order-main">
                <div>
                  <h2>{log.memberName || "Khách đã xóa"}</h2>
                  <p>
                    Người sửa:{" "}
                    <strong>{log.actorName || "Không rõ"}</strong> · Lý do:{" "}
                    {log.reason}
                  </p>
                </div>
                <span>
                  {beforeStatus.label} → {afterStatus.label}
                </span>
              </div>
              <div className="line-list">
                <div className="line-row">
                  <span>
                    <strong>Tổng thực nhận</strong>
                    <small>
                      Đặt {log.before.orderedQuantity} · trước{" "}
                      {log.before.receivedQuantity} · sau{" "}
                      {log.after.receivedQuantity} sản phẩm
                    </small>
                  </span>
                  <span>
                    {money(log.before.receivedAmount)} →{" "}
                    {money(log.after.receivedAmount)}
                  </span>
                </div>
                {changedItems.map((item) => {
                  const previous = log.before.items.find(
                    (candidate) => candidate.productId === item.productId,
                  );
                  return (
                    <div className="line-row" key={item.productId}>
                      <span>
                        <strong>{item.productName}</strong>
                        <small>
                          Đặt {item.quantity} · thực nhận
                        </small>
                      </span>
                      <span>
                        {previous?.receivedQuantity ?? 0} →{" "}
                        {item.receivedQuantity}
                      </span>
                    </div>
                  );
                })}
              </div>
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
