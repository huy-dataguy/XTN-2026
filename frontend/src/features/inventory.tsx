import { useCallback, useMemo, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "../shared/api";
import { useAppConfig } from "../shared/features";
import { useAssistantPageBridge } from "../assistant/AssistantProvider";
import type {
  GiftItem,
  Inventory,
  Page,
  Product,
  ProductRevision,
  User,
  Warehouse,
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
  Segmented,
  StatCard,
  date,
  money,
  useWrite,
} from "../shared/ui";

type InventoryTab = "products" | "lots" | "deleted" | "gifts";

const parseInventoryTab = (value: string | null): InventoryTab =>
  value === "gifts" || value === "lots" || value === "deleted"
    ? value
    : "products";

const revisionActions: Record<
  ProductRevision["action"],
  { label: string; tone: "gray" | "green" | "amber" | "red" | "blue" }
> = {
  CREATE: { label: "Tạo sản phẩm", tone: "green" },
  UPDATE: { label: "Cập nhật thông tin", tone: "blue" },
  ADJUST: { label: "Điều chỉnh tồn", tone: "amber" },
  ACTIVITY: { label: "Ghi hư / tặng", tone: "amber" },
  DELETE: { label: "Xóa sản phẩm", tone: "red" },
  RESTORE: { label: "Khôi phục", tone: "green" },
};

export default function InventoryPage({ user }: { user: User }) {
  const query = useQuery({
    queryKey: ["inventory"],
    queryFn: () => api<Inventory>("/inventory"),
  });
  const isAdmin = user.role === "ADMIN";
  const configQuery = useAppConfig();
  const giftsEnabled = configQuery.data?.features?.gifts === true;
  const giftsReady = !configQuery.isPending;
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = parseInventoryTab(searchParams.get("tab"));
  const tab: InventoryTab =
    requestedTab === "gifts" && giftsReady && !giftsEnabled
      ? "products"
      : requestedTab === "deleted" && !isAdmin
        ? "products"
        : requestedTab;
  const setTab = useCallback(
    (next: InventoryTab) => {
      setSearchParams(
        (prev) => {
          const params = new URLSearchParams(prev);
          if (next === "products") params.delete("tab");
          else params.set("tab", next);
          return params;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const [managing, setManaging] = useState<Warehouse | null>(null);
  const [deleting, setDeleting] = useState<Product | null>(null);
  const [restoring, setRestoring] = useState<Product | null>(null);
  const [historyOf, setHistoryOf] = useState<Product | null>(null);
  const [giftEditing, setGiftEditing] = useState<GiftItem | "new" | null>(null);
  const [giftDeleting, setGiftDeleting] = useState<GiftItem | null>(null);
  const write = useWrite();
  const deletedQuery = useQuery({
    queryKey: ["products-deleted"],
    queryFn: () => api<Page<Product>>("/products/deleted?limit=200"),
    enabled: isAdmin && tab === "deleted",
  });
  const giftQuery = useQuery({
    queryKey: ["gift-items", "admin"],
    queryFn: () =>
      api<{ items: GiftItem[] }>(
        "/gift-items?includeInactive=true&includeDeleted=true",
      ),
    enabled: isAdmin && giftsEnabled && tab === "gifts",
  });
  const data = query.data;
  const term = search.trim().toLowerCase();
  const products = useMemo(
    () =>
      (data?.warehouse || []).filter(
        (item) => !term || item.name.toLowerCase().includes(term),
      ),
    [data, term],
  );
  const lots = useMemo(
    () =>
      (data?.lots || []).filter(
        (item) => !term || item.productName.toLowerCase().includes(term),
      ),
    [data, term],
  );
  const deleted = useMemo(
    () =>
      (deletedQuery.data?.items || []).filter(
        (item) => !term || item.name.toLowerCase().includes(term),
      ),
    [deletedQuery.data, term],
  );
  const gifts = useMemo(
    () =>
      (giftQuery.data?.items || []).filter(
        (item) => !term || item.name.toLowerCase().includes(term),
      ),
    [giftQuery.data, term],
  );
  const tabs: { value: InventoryTab; label: string }[] = [
    { value: "products", label: "Sản phẩm" },
    ...(giftsEnabled
      ? [{ value: "gifts" as const, label: "Quà tặng kèm" }]
      : []),
    { value: "lots", label: "Lô nhập" },
    ...(isAdmin ? [{ value: "deleted" as const, label: "Đã xóa" }] : []),
  ];
  const totals = (data?.warehouse || []).reduce(
    (sum, item) => ({
      sellable: sum.sellable + (item.sellable || 0),
      damaged: sum.damaged + item.damagedOnHand,
      reserved: sum.reserved + item.reserved,
      physical: sum.physical + (item.physical || 0),
    }),
    { sellable: 0, damaged: 0, reserved: 0, physical: 0 },
  );
  const assistantControls = useMemo(
    () => ({
      setTab: (next: string) => {
        if (
          next !== "products" &&
          next !== "gifts" &&
          next !== "lots" &&
          next !== "deleted"
        )
          return;
        if (next === "gifts" && giftsReady && !giftsEnabled) return;
        if (next === "deleted" && !isAdmin) return;
        setTab(next);
      },
      setSearch: (value: string) => setSearch(value),
    }),
    [giftsEnabled, giftsReady, isAdmin, setTab],
  );
  const visibleCount =
    tab === "gifts"
      ? gifts.length
      : tab === "deleted"
        ? deleted.length
        : tab === "lots"
          ? lots.length
          : products.length;
  useAssistantPageBridge({
    page: "Kho & sản phẩm",
    tab,
    search,
    visibleCount,
    controls: assistantControls,
  });

  return (
    <>
      <header className="page-head">
        <div>
          <h1>{isAdmin ? "Kho & sản phẩm" : "Hàng đang giữ"}</h1>
          <p>
            {isAdmin
              ? "Theo dõi hàng tốt, hàng hư và lượng đang giữ."
              : "Số lượng đang giữ theo từng đợt nhận."}
          </p>
        </div>
        {isAdmin && (
          <button
            type="button"
            className="btn primary"
            onClick={() =>
              tab === "gifts" ? setGiftEditing("new") : setCreating(true)
            }
          >
            {tab === "gifts" ? (
              <>
                <Icon name="gift" size={16} /> Thêm quà tặng
              </>
            ) : (
              "Thêm sản phẩm"
            )}
          </button>
        )}
      </header>

      {query.error && <ErrorNotice error={query.error} />}

      <div className="stat-grid">
        <StatCard
          label="Hàng tốt"
          value={query.data ? String(totals.sellable) : "—"}
          icon="inventory"
        />
        <StatCard
          label="Hàng hư"
          value={query.data ? String(totals.damaged) : "—"}
          icon="alert"
          tone="amber"
        />
        <StatCard
          label="Đang giữ"
          value={query.data ? String(totals.reserved) : "—"}
          icon="orders"
          tone="blue"
        />
        <StatCard
          label="Tồn vật lý"
          value={query.data ? String(totals.physical) : "—"}
          icon="finance"
          tone="gray"
        />
      </div>

      <section className="panel">
        <div className="toolbar">
          <Segmented
            value={tab}
            onChange={setTab}
            items={tabs}
          />
          <div className="search-box compact">
            <input
              placeholder={tab === "gifts" ? "Tìm quà tặng" : "Tìm sản phẩm"}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label={tab === "gifts" ? "Tìm quà tặng" : "Tìm sản phẩm"}
            />
          </div>
        </div>

        {tab === "deleted" && deletedQuery.error && (
          <ErrorNotice error={deletedQuery.error} />
        )}

        {tab === "products" && (
          <div className="stock-list">
            {products.map((item) => (
              <div className="stock-row" key={item.id}>
                <div className="stock-name">
                  <ProductThumb src={item.image} name={item.name} />
                  <div>
                    <strong>{item.name}</strong>
                    <small>
                      {item.needsMigration
                        ? "Cần đối soát"
                        : item.active
                          ? "Đang cấp"
                          : "Ngừng cấp"}
                    </small>
                  </div>
                </div>
                <div className="stock-metrics">
                  <span>
                    <b>{item.sellable ?? "—"}</b>
                    <small>Tốt</small>
                  </span>
                  <span>
                    <b>{item.damagedOnHand}</b>
                    <small>Hư</small>
                  </span>
                  <span>
                    <b>{item.available ?? "—"}</b>
                    <small>Khả dụng</small>
                  </span>
                  <span>
                    <b>{money(item.price)}</b>
                    <small>{isAdmin ? money(item.unitCost) : "Giá bán"}</small>
                  </span>
                </div>
                {isAdmin && !item.needsMigration && (
                  <button
                    type="button"
                    className="btn sm"
                    onClick={() => setManaging(item)}
                  >
                    Quản lý
                  </button>
                )}
              </div>
            ))}
            {!products.length && !query.isPending && (
              <p className="muted">Chưa có sản phẩm phù hợp.</p>
            )}
          </div>
        )}

        {tab === "lots" && (
          <div className="stock-list">
            {lots.map((lot) => (
              <div className="stock-row" key={lot.id}>
                <div className="stock-name">
                  <strong>{lot.productName}</strong>
                  <small>Nhận {date(lot.effectiveAt)}</small>
                </div>
                <div className="stock-metrics">
                  <span>
                    <b>{lot.sellable}</b>
                    <small>Tốt</small>
                  </span>
                  <span>
                    <b>{lot.damaged}</b>
                    <small>Hư</small>
                  </span>
                  <span>
                    <b>{lot.physical}</b>
                    <small>Vật lý</small>
                  </span>
                  <span>
                    <b>{money(lot.price)}</b>
                    <small>{isAdmin ? money(lot.unitCost) : "Giá bán"}</small>
                  </span>
                </div>
              </div>
            ))}
            {!lots.length && !query.isPending && (
              <p className="muted">Chưa có lô hàng phù hợp.</p>
            )}
          </div>
        )}

        {tab === "deleted" && (
          <div className="stock-list">
            {deleted.map((item) => (
              <div className="stock-row" key={item.id}>
                <div className="stock-name">
                  <ProductThumb src={item.image} name={item.name} />
                  <div>
                    <strong>{item.name}</strong>
                    <small>
                      Xóa {item.deletedAt ? date(item.deletedAt) : "—"}
                      {item.deleteReason ? ` · ${item.deleteReason}` : ""}
                    </small>
                  </div>
                </div>
                <div className="stock-metrics three">
                  <span>
                    <b>v{item.version}</b>
                    <small>Phiên bản</small>
                  </span>
                  <span>
                    <b>{money(item.price)}</b>
                    <small>Giá bán</small>
                  </span>
                  <span>
                    <b>{item.active ? "Đang cấp" : "Ngừng cấp"}</b>
                    <small>Trạng thái khi xóa</small>
                  </span>
                </div>
                <div className="row-actions">
                  <button
                    type="button"
                    className="btn sm primary"
                    onClick={() => setRestoring(item)}
                  >
                    Khôi phục
                  </button>
                  <button
                    type="button"
                    className="btn sm ghost"
                    onClick={() => setHistoryOf(item)}
                  >
                    Lịch sử
                  </button>
                </div>
              </div>
            ))}
            {deletedQuery.isPending && (
              <p className="loading">Đang tải sản phẩm đã xóa…</p>
            )}
            {!deletedQuery.isPending && !deleted.length && (
              <p className="muted">Chưa có sản phẩm đã xóa.</p>
            )}
          </div>
        )}

        {tab === "gifts" && (
          <div className="stock-list">
            {giftQuery.error && <ErrorNotice error={giftQuery.error} />}
            {giftQuery.isPending && (
              <p className="loading">Đang tải danh mục quà tặng…</p>
            )}
            {gifts.map((item) => (
              <div className="stock-row gift-manage-row" key={item.id}>
                <div className="stock-name">
                  <span className="product-thumb placeholder" aria-hidden="true">
                    <Icon name="gift" size={19} />
                  </span>
                  <div>
                    <strong>{item.name}</strong>
                    <small>
                      {item.deletedAt
                        ? `Đã xóa ${date(item.deletedAt)}${
                            item.deleteReason
                              ? ` · ${item.deleteReason}`
                              : ""
                          }`
                        : item.active
                          ? `Đang dùng · tạo ${date(item.createdAt)}`
                          : "Ngừng dùng"}
                    </small>
                  </div>
                </div>
                <div className="stock-metrics three">
                  <span>
                    <b>v{item.revision}</b>
                    <small>Phiên bản</small>
                  </span>
                  <span>
                    <b>
                      {item.deletedAt
                        ? "Đã xóa"
                        : item.active
                          ? "Đang dùng"
                          : "Ngừng"}
                    </b>
                    <small>Trạng thái</small>
                  </span>
                  <span>
                    <b>{item.createdBy ? "Có người tạo" : "Hệ thống"}</b>
                    <small>Nguồn</small>
                  </span>
                </div>
                <div className="row-actions">
                  {item.deletedAt ? (
                    <button
                      type="button"
                      className="btn sm primary"
                      disabled={write.isPending}
                      onClick={() =>
                        write.mutate(
                          {
                            path: `/gift-items/${item.id}/restore`,
                            body: { version: item.revision },
                          },
                          { onSuccess: () => undefined },
                        )
                      }
                    >
                      Khôi phục
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="btn sm"
                        onClick={() => setGiftEditing(item)}
                      >
                        Sửa
                      </button>
                      <button
                        type="button"
                        className="btn sm ghost"
                        disabled={write.isPending}
                        onClick={() =>
                          write.mutate(
                            {
                              path: `/gift-items/${item.id}`,
                              method: "PUT",
                              body: {
                                active: !item.active,
                                version: item.revision,
                              },
                            },
                            { onSuccess: () => undefined },
                          )
                        }
                      >
                        {item.active ? "Ngừng dùng" : "Mở lại"}
                      </button>
                      <button
                        type="button"
                        className="btn sm ghost danger-text"
                        onClick={() => setGiftDeleting(item)}
                      >
                        Xóa
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
            {!giftQuery.isPending && !gifts.length && (
              <p className="muted">
                {search.trim()
                  ? "Không tìm thấy quà tặng kèm phù hợp."
                  : "Chưa có quà tặng kèm trong danh mục."}
              </p>
            )}
            <MutationStatus pending={write.isPending} error={write.error} />
          </div>
        )}
      </section>

      {query.isPending && <p className="loading">Đang tải kho…</p>}
      {tab !== "deleted" &&
        tab !== "gifts" &&
        !query.isPending &&
        !data?.warehouse.length &&
        !data?.lots.length && (
          <EmptyState
            icon="inventory"
            title="Chưa có hàng trong kho"
            description={
              isAdmin
                ? "Thêm sản phẩm và tồn đầu để bắt đầu cấp hàng."
                : "Hàng sẽ xuất hiện sau khi yêu cầu cấp hàng được nhận."
            }
            action={
              isAdmin ? (
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => setCreating(true)}
                >
                  Thêm sản phẩm
                </button>
              ) : undefined
            }
          />
        )}

      {creating && <ProductDialog onClose={() => setCreating(false)} />}
      {managing && (
        <ManageDialog
          product={managing}
          onClose={() => setManaging(null)}
          onDelete={() => {
            setDeleting(managing);
            setManaging(null);
          }}
          onHistory={() => {
            setHistoryOf(managing);
            setManaging(null);
          }}
        />
      )}
      {deleting && (
        <DeleteProductDialog
          product={deleting}
          onClose={() => setDeleting(null)}
        />
      )}
      {restoring && (
        <RestoreProductDialog
          product={restoring}
          onClose={() => setRestoring(null)}
        />
      )}
      {historyOf && (
        <ProductHistoryDialog
          product={historyOf}
          onClose={() => setHistoryOf(null)}
        />
      )}
      {giftEditing && (
        <GiftItemDialog
          gift={giftEditing === "new" ? null : giftEditing}
          onClose={() => setGiftEditing(null)}
        />
      )}
      <ConfirmDialog
        open={!!giftDeleting}
        title="Xóa quà tặng kèm?"
        description={
          giftDeleting
            ? `Quà tặng kèm “${giftDeleting.name}” sẽ bị ẩn khỏi danh mục chọn quà. Các đơn đã đặt vẫn giữ tên quà; có thể khôi phục trong tab Quà tặng kèm.`
            : ""
        }
        confirmLabel="Xóa quà tặng"
        danger
        pending={write.isPending}
        onClose={() => setGiftDeleting(null)}
        onConfirm={() => {
          if (!giftDeleting) return;
          write.mutate(
            {
              path: `/gift-items/${giftDeleting.id}`,
              method: "DELETE",
              body: { version: giftDeleting.revision },
            },
            { onSuccess: () => setGiftDeleting(null) },
          );
        }}
      />
    </>
  );
}

function GiftItemDialog({
  gift,
  onClose,
}: {
  gift: GiftItem | null;
  onClose: () => void;
}) {
  const write = useWrite();
  const [name, setName] = useState(gift?.name || "");
  return (
    <Dialog
      open
      onClose={onClose}
      title={gift ? "Sửa quà tặng kèm" : "Thêm quà tặng kèm"}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Hủy
          </button>
          <button
            type="submit"
            form="gift-item-form"
            className="btn primary"
            disabled={write.isPending || !name.trim()}
          >
            {gift ? "Lưu thay đổi" : "Tạo quà tặng"}
          </button>
        </>
      }
    >
      <form
        id="gift-item-form"
        onSubmit={(event) => {
          event.preventDefault();
          write.mutate(
            gift
              ? {
                  path: `/gift-items/${gift.id}`,
                  method: "PUT",
                  body: { name: name.trim(), version: gift.revision },
                }
              : {
                  path: "/gift-items",
                  body: { name: name.trim() },
                },
            { onSuccess: onClose },
          );
        }}
      >
        <Field label="Tên quà tặng kèm">
          <input
            autoFocus
            required
            maxLength={200}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Ví dụ: Móc khóa, túi vải, sticker"
          />
        </Field>
        <p className="fine-print">
          Quà tặng kèm được quản lý riêng, không phải sản phẩm và không ảnh
          hưởng tồn kho, giá trị đơn, KPI hay doanh thu. Thành viên chọn quà
          trong danh mục khi đặt đơn.
        </p>
        <MutationStatus pending={write.isPending} error={write.error} />
      </form>
    </Dialog>
  );
}

function ProductThumb({
  src,
  name,
  large,
}: {
  src?: string;
  name: string;
  large?: boolean;
}) {
  return src ? (
    <img
      className={`product-thumb${large ? " lg" : ""}`}
      src={src}
      alt={name}
      loading="lazy"
      referrerPolicy="no-referrer"
    />
  ) : (
    <span
      className={`product-thumb placeholder${large ? " lg" : ""}`}
      aria-hidden="true"
    >
      {name.trim().charAt(0).toUpperCase()}
    </span>
  );
}

function ProductDialog({ onClose }: { onClose: () => void }) {
  const write = useWrite();
  const [form, setForm] = useState({
    name: "",
    price: 0,
    unitCost: "",
    openingStock: 0,
    image: "",
  });
  return (
    <Dialog
      open
      onClose={onClose}
      title="Thêm sản phẩm"
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Hủy
          </button>
          <button
            type="submit"
            form="product-form"
            className="btn primary"
            disabled={write.isPending}
          >
            Tạo sản phẩm
          </button>
        </>
      }
    >
      <form
        id="product-form"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          write.mutate(
            {
              path: "/products",
              body: {
                ...form,
                unitCost: form.unitCost === "" ? null : Number(form.unitCost),
              },
            },
            { onSuccess: onClose },
          );
        }}
      >
        <Field label="Tên sản phẩm">
          <input
            required
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
        </Field>
        <Field label="URL ảnh sản phẩm">
          <input
            type="url"
            inputMode="url"
            placeholder="https://…"
            value={form.image}
            onChange={(event) =>
              setForm({ ...form, image: event.target.value })
            }
          />
        </Field>
        {form.image && (
          <div className="image-preview">
            <ProductThumb src={form.image} name={form.name || "Ảnh"} large />
          </div>
        )}
        <div className="form-grid">
          <Field label="Giá bán (đ)">
            <input
              type="number"
              required
              min="0"
              step="1"
              value={form.price}
              onChange={(event) =>
                setForm({ ...form, price: Number(event.target.value) })
              }
            />
          </Field>
          <Field label="Giá vốn (đ)">
            <input
              type="number"
              min="0"
              step="1"
              placeholder="Không bắt buộc"
              value={form.unitCost}
              onChange={(event) =>
                setForm({ ...form, unitCost: event.target.value })
              }
            />
          </Field>
          <Field label="Tồn tốt đầu kỳ">
            <input
              type="number"
              required
              min="0"
              step="1"
              value={form.openingStock}
              onChange={(event) =>
                setForm({ ...form, openingStock: Number(event.target.value) })
              }
            />
          </Field>
        </div>
        <MutationStatus pending={write.isPending} error={write.error} />
      </form>
    </Dialog>
  );
}

function ManageDialog({
  product,
  onClose,
  onDelete,
  onHistory,
}: {
  product: Product;
  onClose: () => void;
  onDelete: () => void;
  onHistory: () => void;
}) {
  const write = useWrite();
  const [name, setName] = useState(product.name);
  const [price, setPrice] = useState(product.price);
  const [cost, setCost] = useState(product.unitCost?.toString() || "");
  const [image, setImage] = useState(product.image || "");
  const [reason, setReason] = useState("");
  const [delta, setDelta] = useState(0);
  const [damaged, setDamaged] = useState(0);
  const [giftGood, setGiftGood] = useState(0);
  const [giftDamaged, setGiftDamaged] = useState(0);
  const hasStock = (product.onHand ?? 0) !== 0 || (product.reserved ?? 0) !== 0;

  return (
    <Dialog open onClose={onClose} title={product.name} wide>
      <section className="dialog-section">
        <div className="section-head">
          <h3>Giá & trạng thái</h3>
          <Badge tone={product.active ? "green" : "gray"}>
            {product.active ? "Đang cấp" : "Ngừng cấp"}
          </Badge>
        </div>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            write.mutate(
              {
                path: `/products/${product.id}`,
                method: "PUT",
                body: {
                  name,
                  price,
                  unitCost: cost === "" ? null : Number(cost),
                  image,
                },
              },
              { onSuccess: onClose },
            );
          }}
        >
          <Field label="Tên sản phẩm">
            <input
              required
              maxLength={200}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
          <div className="form-grid">
            <Field label="Giá bán cho yêu cầu mới">
              <input
                type="number"
                min="0"
                step="1"
                value={price}
                onChange={(event) => setPrice(Number(event.target.value))}
              />
            </Field>
            <Field label="Giá vốn cho yêu cầu mới">
              <input
                type="number"
                min="0"
                step="1"
                value={cost}
                onChange={(event) => setCost(event.target.value)}
              />
            </Field>
          </div>
          <Field label="URL ảnh sản phẩm">
            <input
              type="url"
              inputMode="url"
              placeholder="https://…"
              value={image}
              onChange={(event) => setImage(event.target.value)}
            />
          </Field>
          <div className="image-preview">
            <ProductThumb src={image} name={product.name} large />
          </div>
          <div className="actions">
            <button
              className="btn primary"
              disabled={write.isPending || !name.trim()}
            >
              Lưu thay đổi
            </button>
            <button
              type="button"
              className="btn ghost"
              disabled={write.isPending}
              onClick={() =>
                write.mutate(
                  {
                    path: `/products/${product.id}`,
                    method: "PUT",
                    body: { active: !product.active },
                  },
                  { onSuccess: onClose },
                )
              }
            >
              {product.active ? "Ngừng cấp" : "Mở lại"}
            </button>
          </div>
        </form>
      </section>

      <section className="dialog-section">
        <h3>Điều chỉnh tồn</h3>
        <div className="form-grid">
          <Field label="Lý do">
            <input
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Nhập hoặc điều chỉnh"
            />
          </Field>
          <Field label="Thay đổi tồn tốt (+/−)">
            <input
              type="number"
              step="1"
              value={delta}
              onChange={(event) => setDelta(Number(event.target.value))}
            />
          </Field>
        </div>
        <button
          type="button"
          className="btn"
          disabled={write.isPending || !reason || !delta}
          onClick={() =>
            write.mutate(
              {
                path: `/products/${product.id}/adjust`,
                body: { delta, reason },
              },
              { onSuccess: onClose },
            )
          }
        >
          Ghi biến động tồn
        </button>
      </section>

      <section className="dialog-section">
        <h3>Ghi hư / tặng</h3>
        <div className="quantity-grid">
          {[
            ["Hư mới", damaged, setDamaged],
            ["Tặng tốt", giftGood, setGiftGood],
            ["Tặng hư", giftDamaged, setGiftDamaged],
          ].map(([label, value, setter]) => (
            <Field key={String(label)} label={String(label)}>
              <input
                type="number"
                min="0"
                step="1"
                value={value as number}
                onChange={(event) =>
                  (setter as (value: number) => void)(Number(event.target.value))
                }
              />
            </Field>
          ))}
        </div>
        <button
          type="button"
          className="btn"
          disabled={
            write.isPending || !reason || damaged + giftGood + giftDamaged === 0
          }
          onClick={() =>
            write.mutate(
              {
                path: `/products/${product.id}/activity`,
                body: { damaged, giftGood, giftDamaged, reason },
              },
              { onSuccess: onClose },
            )
          }
        >
          Ghi hư / tặng
        </button>
        <p className="fine-print">Dùng chung ô lý do ở phần điều chỉnh tồn.</p>
      </section>

      <section className="dialog-section">
        <h3>Lịch sử & xóa</h3>
        <p className="fine-print">
          Mỗi thay đổi sản phẩm được lưu thành một phiên bản kèm người thực
          hiện. Sản phẩm đã xóa nằm trong tab “Đã xóa” và có thể khôi phục.
        </p>
        <div className="actions">
          <button
            type="button"
            className="btn ghost"
            disabled={write.isPending}
            onClick={onHistory}
          >
            Xem lịch sử (v{product.version})
          </button>
          <button
            type="button"
            className="btn ghost danger-text"
            disabled={write.isPending}
            onClick={onDelete}
          >
            Xóa sản phẩm
          </button>
        </div>
        {hasStock && (
          <p className="fine-print">
            Sản phẩm còn tồn kho. Hộp thoại xóa sẽ cho phép xuất hủy toàn bộ
            tồn còn lại trước khi xóa (nếu sản phẩm chưa có đợt nhận hàng).
          </p>
        )}
      </section>
      <MutationStatus pending={write.isPending} error={write.error} />
    </Dialog>
  );
}

function DeleteProductDialog({
  product,
  onClose,
}: {
  product: Product;
  onClose: () => void;
}) {
  const write = useWrite();
  const [reason, setReason] = useState("");
  const [writeOff, setWriteOff] = useState(false);
  const onHand = product.onHand ?? 0;
  const damaged = product.damagedOnHand ?? 0;
  const sellable = Math.max(onHand - damaged, 0);
  const reserved = product.reserved ?? 0;
  const receiptCount = product.receiptCount ?? 0;
  const hasStock = onHand !== 0;
  const blocked = receiptCount > 0 || reserved > 0;
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Xóa sản phẩm · ${product.name}`}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Hủy
          </button>
          <button
            type="submit"
            form="delete-product-form"
            className="btn danger"
            disabled={
              write.isPending ||
              !reason.trim() ||
              blocked ||
              (hasStock && !writeOff)
            }
          >
            Xóa sản phẩm
          </button>
        </>
      }
    >
      <form
        id="delete-product-form"
        onSubmit={(event) => {
          event.preventDefault();
          write.mutate(
            {
              path: `/products/${product.id}`,
              method: "DELETE",
              body: {
                reason: reason.trim(),
                version: product.version,
                writeOffStock: writeOff,
              },
            },
            { onSuccess: onClose },
          );
        }}
      >
        <p className="dialog-text">
          Sản phẩm sẽ bị ẩn khỏi kho và không thể dùng cho yêu cầu mới. Lịch
          sử, lô hàng và các bút toán cũ vẫn được giữ; quản trị có thể khôi
          phục sản phẩm trong tab “Đã xóa”.
        </p>
        {receiptCount > 0 ? (
          <p className="fine-print danger-text">
            Sản phẩm đã có {receiptCount} đợt nhận hàng nên không thể xóa. Hãy
            dùng “Ngừng cấp” để giữ lịch sử.
          </p>
        ) : reserved > 0 ? (
          <p className="fine-print danger-text">
            Sản phẩm đang giữ {reserved} cho đơn chưa xử lý. Hủy hoặc nhận đủ
            đơn trước khi xóa.
          </p>
        ) : hasStock ? (
          <>
            <p className="fine-print">
              Tồn hiện tại: <strong>{sellable}</strong> tốt,{" "}
              <strong>{damaged}</strong> hư. Để xóa, cần xuất hủy toàn bộ tồn
              còn lại.
            </p>
            <label className="check-row">
              <input
                type="checkbox"
                checked={writeOff}
                onChange={(event) => setWriteOff(event.target.checked)}
              />
              <span>
                Xuất hủy {sellable} hàng tốt và {damaged} hàng hư rồi xóa
              </span>
            </label>
            <p className="fine-print">
              Hệ thống ghi bút toán xuất hủy vào tuần hiện tại. Hàng tốt bị
              tính chi phí hủy; hàng hư đã ghi nhận chi phí trước đó.
            </p>
          </>
        ) : (
          <p className="fine-print">
            Sản phẩm không còn tồn kho, có thể xóa an toàn.
          </p>
        )}
        <Field label="Lý do xóa">
          <textarea
            autoFocus
            required
            maxLength={200}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Ví dụ: tạo nhầm sản phẩm, nhập sai tên"
          />
        </Field>
        <p className="fine-print">
          Kiểm tra phiên bản v{product.version} để tránh xóa nhầm dữ liệu vừa
          được người khác thay đổi.
        </p>
        <MutationStatus pending={write.isPending} error={write.error} />
      </form>
    </Dialog>
  );
}

function RestoreProductDialog({
  product,
  onClose,
}: {
  product: Product;
  onClose: () => void;
}) {
  const write = useWrite();
  const [reason, setReason] = useState("");
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Khôi phục sản phẩm · ${product.name}`}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Hủy
          </button>
          <button
            type="submit"
            form="restore-product-form"
            className="btn primary"
            disabled={write.isPending}
          >
            Khôi phục
          </button>
        </>
      }
    >
      <form
        id="restore-product-form"
        onSubmit={(event) => {
          event.preventDefault();
          write.mutate(
            {
              path: `/products/${product.id}/restore`,
              body: {
                version: product.version,
                ...(reason.trim() ? { reason: reason.trim() } : {}),
              },
            },
            { onSuccess: onClose },
          );
        }}
      >
        <p className="dialog-text">
          Sản phẩm sẽ trở lại kho với trạng thái trước khi xóa. Lần khôi phục
          được ghi vào lịch sử thành phiên bản mới.
        </p>
        <Field label="Lý do khôi phục (không bắt buộc)">
          <textarea
            maxLength={200}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Ví dụ: xóa nhầm, cần bán lại"
          />
        </Field>
        <MutationStatus pending={write.isPending} error={write.error} />
      </form>
    </Dialog>
  );
}

function ProductHistoryDialog({
  product,
  onClose,
}: {
  product: Product;
  onClose: () => void;
}) {
  const query = useQuery({
    queryKey: ["product-history", product.id],
    queryFn: () =>
      api<{ items: ProductRevision[] }>(`/products/${product.id}/history`),
  });
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Lịch sử sản phẩm · ${product.name}`}
      wide
    >
      <p className="fine-print">
        Mỗi dòng là một phiên bản đã lưu. Phiên bản mới nhất ở trên cùng.
      </p>
      {query.error && <ErrorNotice error={query.error} />}
      {query.isPending && <p className="loading">Đang tải lịch sử…</p>}
      {query.data && !query.data.items.length && (
        <p className="muted">Chưa có lịch sử cho sản phẩm này.</p>
      )}
      <ol className="history-list">
        {(query.data?.items || []).map((item) => (
          <li className="history-row" key={item.id}>
            <div className="history-head">
              <strong>
                v{item.revision} · {revisionActions[item.action].label}
              </strong>
              <Badge tone={revisionActions[item.action].tone}>
                {item.actorName || "Hệ thống"}
              </Badge>
            </div>
            <small>
              {date(item.createdAt)}
              {item.reason ? ` · ${item.reason}` : ""}
            </small>
            <p className="fine-print">
              Giá bán {money(item.snapshot.price)} · giá vốn{" "}
              {money(item.snapshot.unitCost)} · tồn {item.snapshot.onHand} ·
              giữ {item.snapshot.reserved} ·{" "}
              {item.snapshot.active ? "đang cấp" : "ngừng cấp"}
            </p>
          </li>
        ))}
      </ol>
    </Dialog>
  );
}
