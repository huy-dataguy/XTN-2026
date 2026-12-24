import { useEffect, useState, type ReactNode } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "../shared/api";
import type {
  OrderReceiptLog,
  OrderWeek,
  OrderWeekLog,
  OrderWeekLogSnapshot,
  ReceiptLogSnapshot,
} from "../shared/types";
import {
  Badge,
  EmptyState,
  ErrorNotice,
  Icon,
  PageHeader,
  Segmented,
  date,
  money,
  orderStatus,
} from "../shared/ui";

const PAGE_SIZE = 25;

type LogView = "weeks" | "receipts";
type LogPage<T> = {
  items: T[];
  total: number;
  hasMore: boolean;
  offset: number;
  limit: number;
};

const dayLabel = (value: string) =>
  new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(new Date(`${value}T00:00:00+07:00`));
const weekRangeLabel = (start: string, end: string) =>
  `${dayLabel(start)} – ${dayLabel(end)}`;

function useDebouncedValue<T>(value: T, delay = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

function StatusBadge({ status }: { status?: string | null }) {
  if (!status) return <span className="muted">—</span>;
  const meta = orderStatus[status];
  return (
    <Badge tone={meta?.tone || "gray"}>{meta?.label || status}</Badge>
  );
}

function StatusFlow({
  before,
  after,
}: {
  before?: string | null;
  after?: string | null;
}) {
  if (before && after && before === after) {
    return <StatusBadge status={after} />;
  }
  return (
    <span className="log-flow">
      <StatusBadge status={before} />
      <span className="log-arrow" aria-hidden="true">
        →
      </span>
      <StatusBadge status={after} />
    </span>
  );
}

type WeekState = {
  label: string;
  tone: "gray" | "green" | "amber" | "blue" | "red";
};
function weekState(snapshot: OrderWeekLogSnapshot | null): WeekState {
  if (!snapshot) return { label: "—", tone: "gray" };
  if (!snapshot.locked)
    return snapshot.reopened
      ? { label: "Đã mở lại", tone: "amber" }
      : { label: "Đang mở", tone: "green" };
  return snapshot.autoLocked
    ? { label: "Tự động khóa", tone: "gray" }
    : { label: "Đã khóa", tone: "gray" };
}
function WeekStateFlow({
  before,
  after,
}: {
  before: OrderWeekLogSnapshot | null;
  after: OrderWeekLogSnapshot | null;
}) {
  const prev = weekState(before);
  const next = weekState(after);
  if (prev.label === next.label) return <Badge tone={next.tone}>{next.label}</Badge>;
  return (
    <span className="log-flow">
      <Badge tone={prev.tone}>{prev.label}</Badge>
      <span className="log-arrow" aria-hidden="true">
        →
      </span>
      <Badge tone={next.tone}>{next.label}</Badge>
    </span>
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
const weekActionGroups: {
  label: string;
  actions: OrderWeekLog["action"][];
}[] = [
  { label: "Tuần đặt hàng", actions: ["LOCK", "UNLOCK"] },
  {
    label: "Đơn hàng",
    actions: ["ORDER_CREATE", "ORDER_AMEND", "ORDER_STATUS", "ORDER_PACK"],
  },
  {
    label: "Nhận hàng & khác",
    actions: [
      "ORDER_RECEIVE",
      "ORDER_RECEIPT_ADJUST",
      "ORDER_SHORT_CLOSE",
      "ORDER_RECEIPT_VOID",
      "ORDER_ARCHIVE",
      "ORDER_RESTORE",
    ],
  },
];
const receiptLogActionLabels: Record<OrderReceiptLog["action"], string> = {
  ADJUST_RECEIPT: "Sửa xác nhận",
  SHORT_CLOSE: "Chốt nhận thiếu",
  VOID_RECEIPT: "Hoàn tác đợt nhận",
};
const receiptLogActionTones: Record<
  OrderReceiptLog["action"],
  "gray" | "green" | "amber" | "blue" | "red"
> = {
  ADJUST_RECEIPT: "blue",
  SHORT_CLOSE: "amber",
  VOID_RECEIPT: "red",
};

type ChangeRow = { key: string; name: string; detail: string };

function weekSnapshotChanges(
  before: OrderWeekLogSnapshot | null,
  after: OrderWeekLogSnapshot | null,
): ChangeRow[] {
  const rows: ChangeRow[] = [];
  const beforeItems = new Map(
    (before?.items || []).map((item) => [item.productId, item]),
  );
  const afterItems = new Map(
    (after?.items || []).map((item) => [item.productId, item]),
  );
  const ids = new Set([...beforeItems.keys(), ...afterItems.keys()]);
  for (const id of ids) {
    const prev = beforeItems.get(id);
    const next = afterItems.get(id);
    const prevQty = prev?.quantity || 0;
    const nextQty = next?.quantity || 0;
    const prevReceived = prev?.receivedQuantity || 0;
    const nextReceived = next?.receivedQuantity || 0;
    const prevPrice = prev?.price;
    const nextPrice = next?.price;
    if (
      prevQty === nextQty &&
      prevReceived === nextReceived &&
      prevPrice === nextPrice
    )
      continue;
    const parts: string[] = [];
    if (prevQty !== nextQty) parts.push(`Đặt ${prevQty} → ${nextQty}`);
    if (prevReceived !== nextReceived)
      parts.push(`Thực nhận ${prevReceived} → ${nextReceived}`);
    if (prevPrice != null && nextPrice != null && prevPrice !== nextPrice)
      parts.push(`Giá ${money(prevPrice)} → ${money(nextPrice)}`);
    rows.push({
      key: `product-${id}`,
      name: next?.productName || prev?.productName || "Sản phẩm",
      detail: parts.join(" · "),
    });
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
    if (prev === next) continue;
    rows.push({
      key: `gift-${name}`,
      name: `Quà tặng kèm · ${name}`,
      detail: `Số lượng ${prev} → ${next}`,
    });
  }
  return rows;
}

function receiptSnapshotChanges(
  before: ReceiptLogSnapshot,
  after: ReceiptLogSnapshot,
): ChangeRow[] {
  const rows: ChangeRow[] = [];
  const beforeItems = new Map(
    (before?.items || []).map((item) => [item.productId, item]),
  );
  const afterItems = new Map(
    (after?.items || []).map((item) => [item.productId, item]),
  );
  const ids = new Set([...beforeItems.keys(), ...afterItems.keys()]);
  for (const id of ids) {
    const prev = beforeItems.get(id);
    const next = afterItems.get(id);
    const prevReceived = prev?.receivedQuantity || 0;
    const nextReceived = next?.receivedQuantity || 0;
    const prevAmount = prev?.receivedAmount || 0;
    const nextAmount = next?.receivedAmount || 0;
    const prevQty = prev?.quantity || 0;
    const nextQty = next?.quantity || 0;
    if (
      prevReceived === nextReceived &&
      prevAmount === nextAmount &&
      prevQty === nextQty
    )
      continue;
    const parts: string[] = [`Thực nhận ${prevReceived} → ${nextReceived}`];
    if (prevQty !== nextQty) parts.push(`Đặt ${prevQty} → ${nextQty}`);
    else if (nextQty) parts.push(`Đặt ${nextQty}`);
    if (prevAmount !== nextAmount)
      parts.push(`${money(prevAmount)} → ${money(nextAmount)}`);
    rows.push({
      key: `product-${id}`,
      name: next?.productName || prev?.productName || "Sản phẩm",
      detail: parts.join(" · "),
    });
  }
  return rows;
}

function LogPager({
  offset,
  limit,
  total,
  count,
  onChange,
}: {
  offset: number;
  limit: number;
  total: number;
  count: number;
  onChange: (value: number) => void;
}) {
  if (!total) return null;
  const start = offset + 1;
  const end = Math.min(offset + count, total);
  return (
    <div className="page-controls log-pager">
      <button
        type="button"
        className="btn sm"
        disabled={offset === 0}
        onClick={() => onChange(Math.max(0, offset - limit))}
      >
        <Icon name="left" size={15} /> Trước
      </button>
      <span>
        {start}–{end} / {total} bản ghi
      </span>
      <button
        type="button"
        className="btn sm"
        disabled={offset + count >= total}
        onClick={() => onChange(offset + limit)}
      >
        Sau <Icon name="right" size={15} />
      </button>
    </div>
  );
}

function LogFilterPanel({
  weekFilter,
  onWeek,
  weeks,
  actionFilter,
  onAction,
  actionOptions,
  search,
  onSearch,
  searchPlaceholder,
  fromDate,
  onFromDate,
  toDate,
  onToDate,
  hasFilters,
  onReset,
  fetching,
  onRefresh,
}: {
  weekFilter: string;
  onWeek: (value: string) => void;
  weeks: OrderWeek[];
  actionFilter: string;
  onAction: (value: string) => void;
  actionOptions: ReactNode;
  search: string;
  onSearch: (value: string) => void;
  searchPlaceholder: string;
  fromDate: string;
  onFromDate: (value: string) => void;
  toDate: string;
  onToDate: (value: string) => void;
  hasFilters: boolean;
  onReset: () => void;
  fetching: boolean;
  onRefresh: () => void;
}) {
  const invalidRange =
    (!!fromDate && !!toDate && fromDate > toDate) ||
    !!fromDate !== !!toDate;
  const rangeHint =
    invalidRange && (!!fromDate || !!toDate)
      ? fromDate && toDate && fromDate > toDate
        ? "Khoảng ngày chưa hợp lệ: Từ ngày phải trước hoặc bằng Đến ngày."
        : "Chọn đủ cả Từ ngày và Đến ngày để lọc theo khoảng."
      : "Tìm theo người thực hiện, khách hàng, lý do, sản phẩm hoặc mã đơn.";
  return (
    <section className="panel log-filter-panel">
      <div className="log-filter-top">
        <div className="search-box compact log-search">
          <Icon name="search" size={18} />
          <input
            type="search"
            placeholder={searchPlaceholder}
            value={search}
            onChange={(event) => onSearch(event.target.value)}
            aria-label={searchPlaceholder}
          />
        </div>
        <button
          type="button"
          className="btn sm"
          onClick={onRefresh}
          disabled={fetching}
        >
          Làm mới
        </button>
      </div>
      <div className="log-filter-grid">
        <label className="log-filter-field">
          <span>Tuần đặt hàng</span>
          <select
            className="toolbar-select"
            value={weekFilter}
            onChange={(event) => onWeek(event.target.value)}
          >
            <option value="ALL">Tất cả tuần</option>
            {weeks.map((week) => (
              <option key={week.id} value={week.id}>
                Tuần {week.weekNumber} ({weekRangeLabel(week.startDate, week.endDate)})
              </option>
            ))}
          </select>
        </label>
        <label className="log-filter-field">
          <span>Loại thao tác</span>
          <select
            className="toolbar-select"
            value={actionFilter}
            onChange={(event) => onAction(event.target.value)}
          >
            <option value="ALL">Tất cả thao tác</option>
            {actionOptions}
          </select>
        </label>
        <label className="log-filter-field">
          <span>Từ ngày</span>
          <input
            type="date"
            value={fromDate}
            onChange={(event) => onFromDate(event.target.value)}
          />
        </label>
        <label className="log-filter-field">
          <span>Đến ngày</span>
          <input
            type="date"
            value={toDate}
            onChange={(event) => onToDate(event.target.value)}
          />
        </label>
      </div>
      <div className="log-filter-note">
        <small className={invalidRange && (fromDate || toDate) ? "log-filter-warn" : ""}>
          {rangeHint}
        </small>
        {hasFilters && (
          <button type="button" className="btn sm ghost" onClick={onReset}>
            Xóa bộ lọc
          </button>
        )}
      </div>
    </section>
  );
}

function filterParams({
  weekFilter,
  actionFilter,
  search,
  fromDate,
  toDate,
  offset,
}: {
  weekFilter: string;
  actionFilter: string;
  search: string;
  fromDate: string;
  toDate: string;
  offset: number;
}) {
  const params = new URLSearchParams({
    limit: String(PAGE_SIZE),
    offset: String(offset),
  });
  if (weekFilter !== "ALL") params.set("weekId", weekFilter);
  if (actionFilter !== "ALL") params.set("action", actionFilter);
  if (search.trim()) params.set("search", search.trim());
  if (fromDate && toDate && fromDate <= toDate) {
    params.set("fromDate", fromDate);
    params.set("toDate", toDate);
  }
  return params;
}

function WeekLogs({ weeks }: { weeks: OrderWeek[] }) {
  const [weekFilter, setWeekFilter] = useState("ALL");
  const [actionFilter, setActionFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const searchTerm = useDebouncedValue(search.trim());
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [offset, setOffset] = useState(0);

  const params = filterParams({
    weekFilter,
    actionFilter,
    search: searchTerm,
    fromDate,
    toDate,
    offset,
  });
  const query = useQuery({
    queryKey: ["order-week-logs", params.toString()],
    queryFn: () =>
      api<LogPage<OrderWeekLog>>(`/order-weeks/logs?${params.toString()}`),
    placeholderData: keepPreviousData,
  });
  const data = query.data;
  const hasFilters =
    weekFilter !== "ALL" ||
    actionFilter !== "ALL" ||
    !!search.trim() ||
    !!fromDate ||
    !!toDate;

  return (
    <>
      <LogFilterPanel
        weekFilter={weekFilter}
        onWeek={(value) => {
          setOffset(0);
          setWeekFilter(value);
        }}
        weeks={weeks}
        actionFilter={actionFilter}
        onAction={(value) => {
          setOffset(0);
          setActionFilter(value);
        }}
        actionOptions={weekActionGroups.map((group) => (
          <optgroup label={group.label} key={group.label}>
            {group.actions.map((action) => (
              <option key={action} value={action}>
                {weekLogActionLabels[action]}
              </option>
            ))}
          </optgroup>
        ))}
        search={search}
        onSearch={(value) => {
          setOffset(0);
          setSearch(value);
        }}
        searchPlaceholder="Tìm người thực hiện, khách, lý do, sản phẩm, mã đơn…"
        fromDate={fromDate}
        onFromDate={(value) => {
          setOffset(0);
          setFromDate(value);
        }}
        toDate={toDate}
        onToDate={(value) => {
          setOffset(0);
          setToDate(value);
        }}
        hasFilters={hasFilters}
        onReset={() => {
          setOffset(0);
          setWeekFilter("ALL");
          setActionFilter("ALL");
          setSearch("");
          setFromDate("");
          setToDate("");
        }}
        fetching={query.isFetching}
        onRefresh={() => void query.refetch()}
      />

      <div className="log-results-head">
        <div>
          <strong>Khóa/mở tuần &amp; thay đổi đơn hàng</strong>
          <small>
            Ghi lại ai khóa, ai mở lại tuần và mọi thay đổi đơn hàng (đặc biệt
            trong thời gian tuần được mở lại); chỉ quản trị xem được.
          </small>
        </div>
        <div className="log-results-meta">
          {query.isFetching && (
            <span className="log-fetching" role="status">
              Đang tải…
            </span>
          )}
          {data && <Badge tone="blue">{data.total} bản ghi</Badge>}
        </div>
      </div>

      {query.error && (
        <ErrorNotice error={query.error} retry={() => void query.refetch()} />
      )}
      {query.isPending && <p className="loading">Đang tải lịch sử…</p>}
      {data && !data.items.length && (
        <EmptyState
          icon={hasFilters ? "search" : "archive"}
          title={
            hasFilters ? "Không có bản ghi phù hợp" : "Chưa có lịch sử hoạt động"
          }
          description={
            hasFilters
              ? "Thử xóa bộ lọc hoặc mở rộng khoảng ngày để xem thêm."
              : "Các lần khóa/mở tuần và thay đổi đơn hàng sẽ xuất hiện tại đây."
          }
        />
      )}

      <div className="log-list">
        {data?.items.map((log) => {
          const isWeekAction = log.action === "LOCK" || log.action === "UNLOCK";
          const tone = weekLogActionTones[log.action] || "gray";
          const changes = isWeekAction
            ? []
            : weekSnapshotChanges(log.before, log.after);
          const beforeAmount = log.before?.totalAmount;
          const afterAmount = log.after?.totalAmount;
          const amountChanged =
            !isWeekAction && beforeAmount !== afterAmount;
          return (
            <article className={`log-card tone-${tone}`} key={log.id}>
              <header className="log-card-head">
                <div className="log-card-tags">
                  <Badge tone={tone}>
                    {weekLogActionLabels[log.action] || log.action}
                  </Badge>
                  <span className="period-chip">
                    Tuần {log.weekNumber} ·{" "}
                    {weekRangeLabel(log.weekStart, log.weekEnd)}
                  </span>
                  {!isWeekAction && log.orderId && (
                    <span className="period-chip subtle">
                      Đơn #{log.orderId.slice(-6)}
                    </span>
                  )}
                </div>
                <time className="log-time" dateTime={log.createdAt}>
                  {date(log.createdAt)}
                </time>
              </header>
              <div className="log-card-main">
                <div className="log-card-subject">
                  <h2>
                    {isWeekAction
                      ? log.actorName || "Không rõ"
                      : log.memberName || "Khách đã xóa"}
                  </h2>
                  <p className="log-card-meta">
                    Người thực hiện:{" "}
                    <strong>{log.actorName || "Không rõ"}</strong>
                  </p>
                  {log.reason && (
                    <blockquote className="log-reason">
                      <span>Lý do</span>
                      {log.reason}
                    </blockquote>
                  )}
                </div>
                <div className="log-transition">
                  <span className="log-transition-label">
                    {isWeekAction ? "Trạng thái tuần" : "Trạng thái đơn"}
                  </span>
                  {isWeekAction ? (
                    <WeekStateFlow before={log.before} after={log.after} />
                  ) : (
                    <StatusFlow
                      before={log.before?.status}
                      after={log.after?.status}
                    />
                  )}
                </div>
              </div>
              {!isWeekAction &&
                (amountChanged || changes.length > 0) && (
                  <div className="log-card-summary">
                    {amountChanged && (
                      <span className="log-amount">
                        <small>Giá trị đơn</small>
                        <strong>
                          {money(beforeAmount ?? 0)} →{" "}
                          {money(afterAmount ?? 0)}
                        </strong>
                      </span>
                    )}
                    <span className="log-change-count">
                      {changes.length
                        ? `${changes.length} thay đổi sản phẩm / quà`
                        : "Không đổi số lượng sản phẩm"}
                    </span>
                  </div>
                )}
              {!isWeekAction && changes.length > 0 && (
                <details className="log-details">
                  <summary>
                    <Icon name="down" size={15} />
                    Xem chi tiết thay đổi ({changes.length})
                  </summary>
                  <ul className="log-change-list">
                    {changes.map((change) => (
                      <li key={change.key}>
                        <strong>{change.name}</strong>
                        <span>{change.detail}</span>
                      </li>
                    ))}
                  </ul>
                  <small className="log-version">
                    Phiên bản đơn: {log.before?.version ?? "—"} →{" "}
                    {log.after?.version ?? "—"}
                  </small>
                </details>
              )}
            </article>
          );
        })}
      </div>
      {data && (
        <LogPager
          offset={offset}
          limit={PAGE_SIZE}
          total={data.total}
          count={data.items.length}
          onChange={setOffset}
        />
      )}
    </>
  );
}

function ReceiptLogs({ weeks }: { weeks: OrderWeek[] }) {
  const [weekFilter, setWeekFilter] = useState("ALL");
  const [actionFilter, setActionFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const searchTerm = useDebouncedValue(search.trim());
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [offset, setOffset] = useState(0);

  const params = filterParams({
    weekFilter,
    actionFilter,
    search: searchTerm,
    fromDate,
    toDate,
    offset,
  });
  const query = useQuery({
    queryKey: ["order-receipt-logs", params.toString()],
    queryFn: () =>
      api<LogPage<OrderReceiptLog>>(`/orders/receipt-logs?${params.toString()}`),
    placeholderData: keepPreviousData,
  });
  const data = query.data;
  const hasFilters =
    weekFilter !== "ALL" ||
    actionFilter !== "ALL" ||
    !!search.trim() ||
    !!fromDate ||
    !!toDate;

  return (
    <>
      <LogFilterPanel
        weekFilter={weekFilter}
        onWeek={(value) => {
          setOffset(0);
          setWeekFilter(value);
        }}
        weeks={weeks}
        actionFilter={actionFilter}
        onAction={(value) => {
          setOffset(0);
          setActionFilter(value);
        }}
        actionOptions={Object.entries(receiptLogActionLabels).map(
          ([action, label]) => (
            <option key={action} value={action}>
              {label}
            </option>
          ),
        )}
        search={search}
        onSearch={(value) => {
          setOffset(0);
          setSearch(value);
        }}
        searchPlaceholder="Tìm người sửa, khách, lý do, sản phẩm, mã đơn…"
        fromDate={fromDate}
        onFromDate={(value) => {
          setOffset(0);
          setFromDate(value);
        }}
        toDate={toDate}
        onToDate={(value) => {
          setOffset(0);
          setToDate(value);
        }}
        hasFilters={hasFilters}
        onReset={() => {
          setOffset(0);
          setWeekFilter("ALL");
          setActionFilter("ALL");
          setSearch("");
          setFromDate("");
          setToDate("");
        }}
        fetching={query.isFetching}
        onRefresh={() => void query.refetch()}
      />

      <div className="log-results-head">
        <div>
          <strong>Lịch sử sửa xác nhận nhận hàng</strong>
          <small>
            Lưu mọi thay đổi xác nhận nhận hàng, chốt nhận thiếu và hoàn tác đợt
            nhận; tất cả chủ cửa hàng đều xem được.
          </small>
        </div>
        <div className="log-results-meta">
          {query.isFetching && (
            <span className="log-fetching" role="status">
              Đang tải…
            </span>
          )}
          {data && <Badge tone="amber">{data.total} lần sửa</Badge>}
        </div>
      </div>

      {query.error && (
        <ErrorNotice error={query.error} retry={() => void query.refetch()} />
      )}
      {query.isPending && <p className="loading">Đang tải lịch sử…</p>}
      {data && !data.items.length && (
        <EmptyState
          icon={hasFilters ? "search" : "archive"}
          title={
            hasFilters
              ? "Không có bản ghi phù hợp"
              : "Chưa có lần sửa xác nhận nào"
          }
          description={
            hasFilters
              ? "Thử xóa bộ lọc hoặc mở rộng khoảng ngày để xem thêm."
              : "Các lần sửa xác nhận, chốt nhận thiếu và hoàn tác đợt nhận sẽ xuất hiện tại đây."
          }
        />
      )}

      <div className="log-list">
        {data?.items.map((log) => {
          const tone = receiptLogActionTones[log.action] || "gray";
          const changes = receiptSnapshotChanges(log.before, log.after);
          return (
            <article className={`log-card tone-${tone}`} key={log.id}>
              <header className="log-card-head">
                <div className="log-card-tags">
                  <Badge tone={tone}>
                    {receiptLogActionLabels[log.action] || log.action}
                  </Badge>
                  <span className="period-chip">
                    {log.orderWeekNumber != null
                      ? `Tuần ${log.orderWeekNumber}${
                          log.orderWeekStart && log.orderWeekEnd
                            ? ` · ${weekRangeLabel(
                                log.orderWeekStart,
                                log.orderWeekEnd,
                              )}`
                            : ""
                        }`
                      : "Đơn cũ"}
                  </span>
                  <span className="period-chip subtle">
                    Đơn #{log.orderId.slice(-6)}
                  </span>
                </div>
                <time className="log-time" dateTime={log.createdAt}>
                  {date(log.createdAt)}
                </time>
              </header>
              <div className="log-card-main">
                <div className="log-card-subject">
                  <h2>{log.memberName || "Khách đã xóa"}</h2>
                  <p className="log-card-meta">
                    Người sửa: <strong>{log.actorName || "Không rõ"}</strong>
                  </p>
                  {log.reason && (
                    <blockquote className="log-reason">
                      <span>Lý do</span>
                      {log.reason}
                    </blockquote>
                  )}
                </div>
                <div className="log-transition">
                  <span className="log-transition-label">Trạng thái đơn</span>
                  <StatusFlow
                    before={log.before.status}
                    after={log.after.status}
                  />
                </div>
              </div>
              <div className="log-card-summary">
                <span className="log-amount">
                  <small>Thực nhận</small>
                  <strong>
                    {log.before.receivedQuantity}/{log.before.orderedQuantity}{" "}
                    → {log.after.receivedQuantity}/{log.after.orderedQuantity}{" "}
                    sản phẩm
                  </strong>
                </span>
                <span className="log-amount">
                  <small>Giá trị thực nhận</small>
                  <strong>
                    {money(log.before.receivedAmount)} →{" "}
                    {money(log.after.receivedAmount)}
                  </strong>
                </span>
              </div>
              {changes.length > 0 && (
                <details className="log-details">
                  <summary>
                    <Icon name="down" size={15} />
                    Xem chi tiết từng sản phẩm ({changes.length})
                  </summary>
                  <ul className="log-change-list">
                    {changes.map((change) => (
                      <li key={change.key}>
                        <strong>{change.name}</strong>
                        <span>{change.detail}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </article>
          );
        })}
      </div>
      {data && (
        <LogPager
          offset={offset}
          limit={PAGE_SIZE}
          total={data.total}
          count={data.items.length}
          onChange={setOffset}
        />
      )}
    </>
  );
}

export default function Logs() {
  const [view, setView] = useState<LogView>("weeks");
  const weeksQuery = useQuery({
    queryKey: ["order-weeks"],
    queryFn: () => api<{ items: OrderWeek[] }>("/order-weeks"),
  });
  const weeks = weeksQuery.data?.items || [];

  return (
    <>
      <PageHeader
        title="Nhật ký"
        description="Tra cứu lịch sử khóa/mở tuần, thay đổi đơn hàng và sửa xác nhận nhận hàng."
      />
      <div className="log-tabs">
        <Segmented
          value={view}
          onChange={setView}
          items={[
            { value: "weeks", label: "Khóa/mở tuần & thay đổi đơn" },
            { value: "receipts", label: "Sửa xác nhận nhận hàng" },
          ]}
        />
      </div>
      {weeksQuery.error && (
        <ErrorNotice
          error={weeksQuery.error}
          retry={() => void weeksQuery.refetch()}
        />
      )}
      {view === "weeks" ? (
        <WeekLogs weeks={weeks} />
      ) : (
        <ReceiptLogs weeks={weeks} />
      )}
    </>
  );
}
