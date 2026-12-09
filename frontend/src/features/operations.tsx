import { useMemo, useState, type DragEvent, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../shared/api";
import type { Page, Statement, Tag, Task, User } from "../shared/types";
import {
  Badge,
  ConfirmDialog,
  Dialog,
  ErrorNotice,
  Field,
  Icon,
  MutationStatus,
  PageControls,
  ReasonDialog,
  Segmented,
  StatCard,
  date,
  effective,
  money,
  nowLocal,
  priorityLabel,
  taskStatus,
  useOffset,
  useWrite,
} from "../shared/ui";

export function Finance() {
  const [offset, setOffset] = useOffset();
  const [tagId, setTagId] = useState("");
  const [creating, setCreating] = useState(false);
  const [managingTags, setManagingTags] = useState(false);
  const [voiding, setVoiding] = useState<Statement | null>(null);
  const tags = useQuery({
    queryKey: ["tags"],
    queryFn: () => api<Page<Tag>>("/tags?limit=200&includeInactive=true"),
  });
  const query = useQuery({
    queryKey: ["statements", offset, tagId],
    queryFn: () =>
      api<Page<Statement>>(`/statements?offset=${offset}&tagId=${tagId}`),
  });
  const summary = useQuery({
    queryKey: ["cash-summary", tagId],
    queryFn: () =>
      api<{ cashIn: number; cashOut: number; netCashFlow: number }>(
        `/cash/summary?tagId=${tagId}`,
      ),
  });
  const write = useWrite();
  const activeTags =
    tags.data?.items.filter((tag) => tag.active !== false) || [];
  const tagName = (id: string) =>
    tags.data?.items.find((tag) => tag.id === id)?.name || "Nhãn lưu trữ";

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Thu / chi</h1>
          <p>Theo dõi dòng tiền độc lập với doanh thu và lợi nhuận.</p>
        </div>
        <div className="page-actions">
          <button
            type="button"
            className="btn ghost"
            onClick={() => setManagingTags(true)}
          >
            Nhãn
          </button>
          <button
            type="button"
            className="btn primary"
            onClick={() => setCreating(true)}
          >
            <Icon name="plus" size={17} /> Ghi giao dịch
          </button>
        </div>
      </header>

      <div className="stat-grid three">
        <StatCard
          label="Tiền vào"
          value={summary.data ? money(summary.data.cashIn) : "—"}
          icon="wallet-in"
        />
        <StatCard
          label="Tiền ra"
          value={summary.data ? money(summary.data.cashOut) : "—"}
          icon="wallet-out"
          tone="amber"
        />
        <StatCard
          label="Dòng tiền thuần"
          value={summary.data ? money(summary.data.netCashFlow) : "—"}
          icon="finance"
          tone="blue"
        />
      </div>
      {summary.error && <ErrorNotice error={summary.error} />}

      <section className="panel">
        <div className="chip-row" role="tablist" aria-label="Lọc theo nhãn">
          <button
            type="button"
            className={`chip${tagId === "" ? " active" : ""}`}
            onClick={() => {
              setTagId("");
              setOffset(0);
            }}
          >
            Tất cả
          </button>
          {activeTags.map((tag) => (
            <button
              type="button"
              key={tag.id}
              className={`chip${tagId === tag.id ? " active" : ""}`}
              onClick={() => {
                setTagId(tag.id);
                setOffset(0);
              }}
            >
              {tag.name}
            </button>
          ))}
        </div>

        {query.error && <ErrorNotice error={query.error} />}
        <div className="statement-list">
          {query.data?.items.map((item) => (
            <div className="statement-row" key={item.id}>
              <span className={`tx-icon ${item.type.toLowerCase()}`}>
                <Icon
                  name={item.type === "IN" ? "wallet-in" : "wallet-out"}
                  size={18}
                />
              </span>
              <div className="member-copy">
                <strong>{item.partnerName}</strong>
                <small>
                  {date(item.transactionDate)} · {item.reference}
                </small>
                {item.description && <small>{item.description}</small>}
                {!!item.tags?.length && (
                  <span className="tag-list">
                    {item.tags.map((id) => (
                      <span key={id}>{tagName(id)}</span>
                    ))}
                  </span>
                )}
              </div>
              <strong className={`amount ${item.type.toLowerCase()}`}>
                {item.type === "IN" ? "+" : "−"}
                {money(item.amount)}
              </strong>
              <button
                type="button"
                className="icon-btn"
                title="Hủy hiệu lực"
                aria-label={`Hủy giao dịch ${item.reference}`}
                onClick={() => setVoiding(item)}
              >
                <Icon name="archive" size={17} />
              </button>
            </div>
          ))}
          {!query.data?.items.length && !query.isPending && (
            <p className="muted">Chưa có giao dịch trong bộ lọc này.</p>
          )}
        </div>
        {!!query.data?.items.length && (
          <PageControls
            offset={offset}
            hasMore={query.data.hasMore}
            onChange={setOffset}
          />
        )}
      </section>

      {query.isPending && <p className="loading">Đang tải giao dịch…</p>}
      {tags.isPending && <p className="loading">Đang tải nhãn…</p>}
      {creating && (
        <TransactionDialog tags={activeTags} onClose={() => setCreating(false)} />
      )}
      {managingTags && (
        <TagsDialog
          tags={tags.data?.items || []}
          onClose={() => setManagingTags(false)}
        />
      )}
      <ReasonDialog
        key={voiding?.id || "closed"}
        open={!!voiding}
        title="Hủy hiệu lực giao dịch"
        label="Lý do hủy"
        confirmLabel="Hủy hiệu lực"
        pending={write.isPending}
        onClose={() => setVoiding(null)}
        onSubmit={(reason) => {
          if (!voiding) return;
          write.mutate(
            {
              path: `/statements/${voiding.id}/void`,
              body: { reason },
            },
            { onSuccess: () => setVoiding(null) },
          );
        }}
      />
      <MutationStatus pending={write.isPending} error={write.error} />
    </>
  );
}

function TransactionDialog({
  tags,
  onClose,
}: {
  tags: Tag[];
  onClose: () => void;
}) {
  const write = useWrite();
  const [form, setForm] = useState({
    when: nowLocal(),
    type: "IN",
    amount: 0,
    partnerName: "",
    description: "",
    tags: [] as string[],
  });
  const amountText = form.amount ? form.amount.toLocaleString("vi-VN") : "";
  const changeAmount = (value: string) => {
    const digits = value.replace(/\D/g, "").slice(0, 13);
    setForm({ ...form, amount: digits ? Number(digits) : 0 });
  };
  const toggleTag = (id: string) =>
    setForm({
      ...form,
      tags: form.tags.includes(id)
        ? form.tags.filter((tag) => tag !== id)
        : [...form.tags, id],
    });
  return (
    <Dialog
      open
      onClose={onClose}
      title="Ghi giao dịch"
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Hủy
          </button>
          <button
            type="submit"
            form="transaction-form"
            className="btn primary"
            disabled={write.isPending || form.amount < 1}
          >
            Ghi giao dịch
          </button>
        </>
      }
    >
      <form
        id="transaction-form"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          const { when, ...values } = form;
          write.mutate(
            {
              path: "/statements",
              body: { ...values, transactionDate: effective(when) },
            },
            { onSuccess: onClose },
          );
        }}
      >
        <Segmented
          value={form.type}
          onChange={(type) => setForm({ ...form, type })}
          items={[
            { value: "IN", label: "Tiền vào" },
            { value: "OUT", label: "Tiền ra" },
          ]}
        />
        <div className="form-grid">
          <Field label="Số tiền (đ)">
            <input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              placeholder="Ví dụ: 150000"
              required
              value={amountText}
              onChange={(event) => changeAmount(event.target.value)}
            />
          </Field>
          <Field label="Ngày giờ giao dịch">
            <input
              type="datetime-local"
              step="any"
              required
              value={form.when}
              onChange={(event) =>
                setForm({ ...form, when: event.target.value })
              }
            />
          </Field>
          <Field label="Đối tác">
            <input
              required
              value={form.partnerName}
              onChange={(event) =>
                setForm({ ...form, partnerName: event.target.value })
              }
            />
          </Field>
        </div>
        <Field label="Nội dung">
          <input
            value={form.description}
            onChange={(event) =>
              setForm({ ...form, description: event.target.value })
            }
          />
        </Field>
        <Field label="Nhãn">
          <div className="tag-picker">
            {tags.map((tag) => (
              <button
                type="button"
                key={tag.id}
                className={`chip${form.tags.includes(tag.id) ? " active" : ""}`}
                onClick={() => toggleTag(tag.id)}
              >
                {tag.name}
              </button>
            ))}
            {!tags.length && <span className="muted">Chưa có nhãn.</span>}
          </div>
        </Field>
        <p className="fine-print">
          Mã giao dịch do hệ thống tự sinh. Thu − chi không phải số dư ngân hàng.
          Không cộng tổng các nhãn với nhau.
        </p>
        <MutationStatus pending={write.isPending} error={write.error} />
      </form>
    </Dialog>
  );
}

function TagsDialog({ tags, onClose }: { tags: Tag[]; onClose: () => void }) {
  const write = useWrite();
  const [name, setName] = useState("");
  const [draft, setDraft] = useState<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState<Tag | null>(null);
  const active = tags.filter((tag) => tag.active !== false);
  const archived = tags.filter((tag) => tag.active === false);

  const saveTag = (tag: Tag) => {
    const next = draft?.id === tag.id ? draft.name.trim() : tag.name;
    if (!next || next === tag.name) {
      setDraft(null);
      return;
    }
    write.mutate(
      { path: `/tags/${tag.id}`, method: "PUT", body: { name: next } },
      { onSuccess: () => setDraft(null) },
    );
  };
  const setActive = (tag: Tag, activeValue: boolean) =>
    write.mutate(
      {
        path: `/tags/${tag.id}`,
        method: "PUT",
        body: { active: activeValue },
      },
      { onSuccess: () => setDeleting(null) },
    );

  return (
    <>
      <Dialog open onClose={onClose} title="Quản lý nhãn giao dịch" wide>
        <form
          className="tag-create"
          onSubmit={(event) => {
            event.preventDefault();
            write.mutate(
              { path: "/tags", body: { name } },
              { onSuccess: () => setName("") },
            );
          }}
        >
          <Field label="Tên nhãn mới">
            <input
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
          <button
            className="btn primary"
            disabled={write.isPending || !name.trim()}
          >
            Tạo nhãn
          </button>
        </form>

        <h3 className="tag-section-title">Đang dùng</h3>
        <div className="tag-config-list">
          {active.map((tag) => {
            const editing = draft?.id === tag.id ? draft : null;
            const value = editing ? editing.name : tag.name;
            return (
              <div className="tag-config-row" key={tag.id}>
                <input
                  aria-label={`Sửa tên nhãn ${tag.name}`}
                  value={value}
                  onChange={(event) =>
                    setDraft({ id: tag.id, name: event.target.value })
                  }
                />
                <button
                  type="button"
                  className="btn sm"
                  disabled={
                    write.isPending ||
                    !editing ||
                    !editing.name.trim() ||
                    editing.name.trim() === tag.name
                  }
                  onClick={() => saveTag(tag)}
                >
                  Lưu
                </button>
                <button
                  type="button"
                  className="btn sm ghost"
                  disabled={write.isPending}
                  onClick={() => setDeleting(tag)}
                >
                  Xóa
                </button>
              </div>
            );
          })}
          {!active.length && <p className="muted">Chưa có nhãn đang dùng.</p>}
        </div>

        {!!archived.length && (
          <>
            <h3 className="tag-section-title">Đã xóa</h3>
            <p className="fine-print">
              Nhãn đã xóa không còn trong bộ lọc và form giao dịch; giao dịch cũ
              vẫn giữ nhãn và có thể khôi phục.
            </p>
            <div className="tag-config-list">
              {archived.map((tag) => (
                <div className="tag-config-row" key={tag.id}>
                  <span className="tag-archived-name">{tag.name}</span>
                  <button
                    type="button"
                    className="btn sm"
                    disabled={write.isPending}
                    onClick={() => setActive(tag, true)}
                  >
                    Khôi phục
                  </button>
                </div>
              ))}
            </div>
          </>
        )}

        <MutationStatus pending={write.isPending} error={write.error} />
      </Dialog>
      <ConfirmDialog
        open={!!deleting}
        title="Xóa nhãn"
        description={`Nhãn “${deleting?.name || ""}” sẽ bị ẩn khỏi bộ lọc và form giao dịch. Giao dịch cũ vẫn giữ nhãn này và có thể khôi phục.`}
        confirmLabel="Xóa nhãn"
        danger
        pending={write.isPending}
        onClose={() => setDeleting(null)}
        onConfirm={() => deleting && setActive(deleting, false)}
      />
    </>
  );
}

const columns = ["TODO", "IN_PROGRESS", "REVIEW", "DONE"] as const;
type TaskColumn = (typeof columns)[number];

export function Tasks() {
  const [offset, setOffset] = useOffset();
  const [creating, setCreating] = useState(false);
  const [assigning, setAssigning] = useState<Task | null>(null);
  const [mobileStatus, setMobileStatus] = useState<TaskColumn>("TODO");
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<TaskColumn | null>(null);
  const query = useQuery({
    queryKey: ["tasks", offset],
    queryFn: () => api<Page<Task>>(`/tasks?offset=${offset}`),
  });
  const ownersQuery = useQuery({
    queryKey: ["users", "task-owners"],
    queryFn: () => api<Page<User>>("/users?limit=200"),
  });
  const client = useQueryClient();
  const items = useMemo(() => query.data?.items || [], [query.data]);
  const owners = useMemo(
    () =>
      (ownersQuery.data?.items || []).filter(
        (user) => user.role === "ADMIN" && user.active,
      ),
    [ownersQuery.data],
  );
  const visible = items.filter((task) => task.status === mobileStatus);
  const move = useMutation({
    mutationFn: ({ id, status }: { id: string; status: TaskColumn }) =>
      api(`/tasks/${id}`, "PUT", { status }),
    onMutate: async ({ id, status }) => {
      await client.cancelQueries({ queryKey: ["tasks", offset] });
      const previous = client.getQueryData<Page<Task>>(["tasks", offset]);
      if (previous) {
        client.setQueryData<Page<Task>>(["tasks", offset], {
          ...previous,
          items: previous.items.map((task) =>
            task.id === id ? { ...task, status } : task,
          ),
        });
      }
      return { previous };
    },
    onError: (_error, _input, context) => {
      if (context?.previous) {
        client.setQueryData(["tasks", offset], context.previous);
      }
    },
    onSettled: async () => {
      await client.invalidateQueries({
        predicate: (cached) => cached.queryKey[0] !== "session",
      });
    },
  });

  const moveTask = (status: TaskColumn) => {
    const id = draggingId;
    setDraggingId(null);
    setDropTarget(null);
    const task = items.find((item) => item.id === id);
    if (!task || task.status === status) return;
    move.mutate({ id: task.id, status });
  };

  const cardDragHandlers = (task: Task) => ({
    draggable: true,
    onDragStart: (event: DragEvent<HTMLElement>) => {
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", task.id);
      setDraggingId(task.id);
    },
    onDragEnd: () => {
      setDraggingId(null);
      setDropTarget(null);
    },
  });

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Công việc</h1>
          <p>Theo dõi việc vận hành nội bộ theo trạng thái.</p>
        </div>
        <button
          type="button"
          className="btn primary"
          onClick={() => setCreating(true)}
        >
          <Icon name="plus" size={17} /> Tạo công việc
        </button>
      </header>

      {query.error && <ErrorNotice error={query.error} />}
      <div className="mobile-only">
        <Segmented
          value={mobileStatus}
          onChange={setMobileStatus}
          items={columns.map((status) => ({
            value: status,
            label: taskStatus[status].label,
          }))}
        />
      </div>

      <div className="kanban kanban-desktop">
        {columns.map((status) => {
          const columnTasks = items.filter((task) => task.status === status);
          return (
            <section
              key={status}
              className={`kanban-column${dropTarget === status ? " drag-over" : ""}`}
              aria-label={taskStatus[status].label}
              onDragEnter={(event) => {
                if (!draggingId) return;
                event.preventDefault();
                setDropTarget(status);
              }}
              onDragOver={(event) => {
                if (!draggingId) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                setDropTarget(status);
              }}
              onDragLeave={(event) => {
                const next = event.relatedTarget as Node | null;
                if (next && event.currentTarget.contains(next)) return;
                setDropTarget((current) =>
                  current === status ? null : current,
                );
              }}
              onDrop={(event) => {
                event.preventDefault();
                moveTask(status);
              }}
            >
              <header>
                <h2>{taskStatus[status].label}</h2>
                <span>{columnTasks.length}</span>
              </header>
              {columnTasks.map((task) => (
                <TaskCard
                  key={task.id}
                  task={task}
                  dragging={draggingId === task.id}
                  onAssign={() => setAssigning(task)}
                  {...cardDragHandlers(task)}
                />
              ))}
              {!columnTasks.length && (
                <p className="kanban-empty">Chưa có việc.</p>
              )}
            </section>
          );
        })}
      </div>

      <div className="task-list kanban-mobile">
        {visible.map((task) => (
          <TaskCard
            key={task.id}
            task={task}
            showStatusControl
            onAssign={() => setAssigning(task)}
          />
        ))}
        {!visible.length && !query.isPending && (
          <p className="muted">Chưa có công việc trong trạng thái này.</p>
        )}
      </div>

      {query.isPending && <p className="loading">Đang tải công việc…</p>}
      {!!query.data?.items.length && (
        <PageControls
          offset={offset}
          hasMore={query.data.hasMore}
          onChange={setOffset}
        />
      )}
      {creating && (
        <TaskDialog
          owners={owners}
          ownersLoading={ownersQuery.isPending}
          onClose={() => setCreating(false)}
        />
      )}
      {assigning && (
        <TaskAssignDialog
          task={assigning}
          owners={owners}
          ownersLoading={ownersQuery.isPending}
          onClose={() => setAssigning(null)}
        />
      )}
      <MutationStatus pending={move.isPending} error={move.error} />
    </>
  );
}

function TaskCard({
  task,
  dragging = false,
  draggable = false,
  showStatusControl = false,
  onAssign,
  onDragStart,
  onDragEnd,
}: {
  task: Task;
  dragging?: boolean;
  draggable?: boolean;
  showStatusControl?: boolean;
  onAssign?: () => void;
  onDragStart?: (event: DragEvent<HTMLElement>) => void;
  onDragEnd?: () => void;
}) {
  const write = useWrite();
  const priority = priorityLabel[task.priority] || {
    label: task.priority,
    tone: "gray" as const,
  };
  return (
    <article
      className={`task-card${dragging ? " dragging" : ""}`}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
    >
      <div className="task-top">
        <Badge tone={priority.tone}>{priority.label}</Badge>
        {task.dueDate && <small>{date(task.dueDate)}</small>}
      </div>
      <h3>{task.title}</h3>
      {task.description && <p>{task.description}</p>}
      {!!task.assignees?.length && (
        <p className="task-assignees" title="Chủ cửa hàng phụ trách">
          <Icon name="team" size={13} />
          <span>
            Phụ trách: {task.assignees.map((assignee) => assignee.name).join(", ")}
          </span>
        </p>
      )}
      <div className="task-actions">
        {showStatusControl && (
          <select
            aria-label="Trạng thái công việc"
            value={task.status}
            disabled={write.isPending}
            onChange={(event) =>
              write.mutate({
                path: `/tasks/${task.id}`,
                method: "PUT",
                body: { status: event.target.value },
              })
            }
          >
            {columns.map((status) => (
              <option key={status} value={status}>
                {taskStatus[status].label}
              </option>
            ))}
          </select>
        )}
        <button
          type="button"
          className="icon-btn"
          aria-label="Phân công công việc"
          title="Phân công"
          disabled={!onAssign}
          onClick={onAssign}
        >
          <Icon name="team" size={16} />
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="Lưu trữ công việc"
          title="Lưu trữ"
          disabled={write.isPending}
          onClick={() =>
            write.mutate({
              path: `/tasks/${task.id}`,
              method: "PUT",
              body: { status: task.status, active: false },
            })
          }
        >
          <Icon name="archive" size={16} />
        </button>
      </div>
      <MutationStatus pending={write.isPending} error={write.error} />
    </article>
  );
}

function TaskDialog({
  owners,
  ownersLoading,
  onClose,
}: {
  owners: User[];
  ownersLoading: boolean;
  onClose: () => void;
}) {
  const write = useWrite();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState("MEDIUM");
  const [dueDate, setDueDate] = useState("");
  const [assigneeIds, setAssigneeIds] = useState<string[]>([]);
  return (
    <Dialog
      open
      onClose={onClose}
      title="Tạo công việc"
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Hủy
          </button>
          <button
            type="submit"
            form="task-form"
            className="btn primary"
            disabled={write.isPending}
          >
            Tạo công việc
          </button>
        </>
      }
    >
      <form
        id="task-form"
        onSubmit={(event) => {
          event.preventDefault();
          write.mutate(
            {
              path: "/tasks",
              body: {
                title,
                description,
                priority,
                assigneeIds,
                dueDate: dueDate
                  ? new Date(`${dueDate}T23:59:59+07:00`).toISOString()
                  : null,
              },
            },
            { onSuccess: onClose },
          );
        }}
      >
        <Field label="Tên công việc">
          <input
            required
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        </Field>
        <Field label="Nội dung">
          <textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </Field>
        <AssigneePicker
          owners={owners}
          loading={ownersLoading}
          selected={assigneeIds}
          onChange={setAssigneeIds}
        />
        <div className="form-grid">
          <Field label="Ưu tiên">
            <select
              value={priority}
              onChange={(event) => setPriority(event.target.value)}
            >
              <option value="LOW">Thấp</option>
              <option value="MEDIUM">Vừa</option>
              <option value="HIGH">Cao</option>
            </select>
          </Field>
          <Field label="Hạn hoàn thành">
            <input
              type="date"
              value={dueDate}
              onChange={(event) => setDueDate(event.target.value)}
            />
          </Field>
        </div>
        <MutationStatus pending={write.isPending} error={write.error} />
      </form>
    </Dialog>
  );
}

function AssigneePicker({
  owners,
  loading,
  selected,
  onChange,
}: {
  owners: User[];
  loading: boolean;
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  const toggle = (id: string) =>
    onChange(
      selected.includes(id)
        ? selected.filter((current) => current !== id)
        : [...selected, id],
    );
  return (
    <Field
      label="Chủ cửa hàng phụ trách"
      hint="Có thể chọn một hoặc nhiều chủ cửa hàng."
    >
      <div
        className="assignee-options"
        role="group"
        aria-label="Chủ cửa hàng phụ trách"
      >
        {loading && <p className="muted">Đang tải chủ cửa hàng…</p>}
        {!loading && !owners.length && (
          <p className="muted">Chưa có chủ cửa hàng đang hoạt động.</p>
        )}
        {owners.map((owner) => (
          <label
            key={owner.id}
            className={`assignee-option${
              selected.includes(owner.id) ? " selected" : ""
            }`}
          >
            <input
              type="checkbox"
              checked={selected.includes(owner.id)}
              onChange={() => toggle(owner.id)}
            />
            <span>{owner.name}</span>
            <small>@{owner.username}</small>
          </label>
        ))}
      </div>
    </Field>
  );
}

function TaskAssignDialog({
  task,
  owners,
  ownersLoading,
  onClose,
}: {
  task: Task;
  owners: User[];
  ownersLoading: boolean;
  onClose: () => void;
}) {
  const write = useWrite();
  const [selected, setSelected] = useState<string[]>(
    (task.assignees || []).map((assignee) => assignee.id),
  );
  return (
    <Dialog
      open
      onClose={onClose}
      title="Phân công công việc"
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Hủy
          </button>
          <button
            type="submit"
            form="task-assign-form"
            className="btn primary"
            disabled={write.isPending || ownersLoading}
          >
            Lưu phân công
          </button>
        </>
      }
    >
      <p className="dialog-task-title">{task.title}</p>
      <form
        id="task-assign-form"
        onSubmit={(event) => {
          event.preventDefault();
          write.mutate(
            {
              path: `/tasks/${task.id}`,
              method: "PUT",
              body: {
                status: task.status,
                assigneeIds: selected.filter((id) =>
                  owners.some((owner) => owner.id === id),
                ),
              },
            },
            { onSuccess: onClose },
          );
        }}
      >
        <AssigneePicker
          owners={owners}
          loading={ownersLoading}
          selected={selected}
          onChange={setSelected}
        />
        <MutationStatus pending={write.isPending} error={write.error} />
      </form>
    </Dialog>
  );
}
