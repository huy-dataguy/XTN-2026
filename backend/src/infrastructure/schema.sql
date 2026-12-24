CREATE SCHEMA IF NOT EXISTS xtn;

CREATE TABLE IF NOT EXISTS xtn.users (
  id text PRIMARY KEY,
  username text NOT NULL UNIQUE,
  password text NOT NULL,
  name text NOT NULL,
  role text NOT NULL CHECK (role IN ('ADMIN', 'DISTRIBUTOR')),
  group_name text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  inventory_revision integer NOT NULL DEFAULT 0,
  token_version integer NOT NULL DEFAULT 0,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS xtn.products (
  id text PRIMARY KEY,
  name text NOT NULL,
  price bigint NOT NULL,
  unit_cost bigint,
  on_hand integer NOT NULL DEFAULT 0,
  damaged_on_hand integer NOT NULL DEFAULT 0,
  reserved integer NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  inventory_version integer,
  category text NOT NULL DEFAULT '',
  image text NOT NULL DEFAULT '',
  stock integer,
  revision integer NOT NULL DEFAULT 0,
  deleted_at timestamptz,
  deleted_by text,
  delete_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS xtn.product_revisions (
  id text PRIMARY KEY,
  product_id text NOT NULL,
  revision integer NOT NULL,
  action text NOT NULL,
  actor_id text,
  reason text,
  snapshot jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS xtn.gift_items (
  id text PRIMARY KEY,
  name text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  revision integer NOT NULL DEFAULT 0,
  deleted_at timestamptz,
  deleted_by text,
  delete_reason text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS xtn.orders (
  id text PRIMARY KEY,
  member_id text NOT NULL,
  member_name text NOT NULL DEFAULT '',
  intended_period_id text,
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  gifts jsonb NOT NULL DEFAULT '[]'::jsonb,
  total_amount bigint NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'RECEIVED_SHORT', 'REJECTED', 'CANCELLED')),
  version integer NOT NULL DEFAULT 0,
  packed_at timestamptz,
  packed_by text,
  schema_version integer NOT NULL DEFAULT 1,
  deleted_at timestamptz,
  deleted_by text,
  delete_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS xtn.receipts (
  id text PRIMARY KEY,
  order_id text,
  member_id text NOT NULL,
  product_id text NOT NULL,
  product_name text NOT NULL DEFAULT '',
  quantity integer NOT NULL,
  price bigint NOT NULL,
  unit_cost bigint,
  effective_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS xtn.receipt_voids (
  id text PRIMARY KEY,
  receipt_id text NOT NULL UNIQUE,
  order_id text NOT NULL,
  member_id text NOT NULL,
  product_id text NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  reason text NOT NULL,
  actor_id text,
  effective_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS xtn.order_receipt_logs (
  id text PRIMARY KEY,
  order_id text NOT NULL,
  member_id text NOT NULL,
  member_name text NOT NULL DEFAULT '',
  actor_id text,
  actor_name text NOT NULL DEFAULT '',
  action text NOT NULL CHECK (action IN ('ADJUST_RECEIPT', 'SHORT_CLOSE', 'VOID_RECEIPT')),
  reason text NOT NULL,
  before jsonb NOT NULL DEFAULT '{}'::jsonb,
  after jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS xtn.reports (
  id text PRIMARY KEY,
  member_id text NOT NULL,
  member_name text NOT NULL DEFAULT '',
  period_id text NOT NULL,
  lines jsonb NOT NULL DEFAULT '[]'::jsonb,
  notes text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'SUPERSEDED')),
  version integer NOT NULL DEFAULT 0,
  replaces_id text,
  submitted_at timestamptz,
  approved_at timestamptz,
  schema_version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS xtn.movements (
  id text PRIMARY KEY,
  product_id text,
  lot_id text,
  member_id text,
  source_id text,
  kind text NOT NULL,
  sellable_delta integer NOT NULL DEFAULT 0,
  damaged_delta integer NOT NULL DEFAULT 0,
  sold integer NOT NULL DEFAULT 0,
  damaged integer NOT NULL DEFAULT 0,
  gift_good integer NOT NULL DEFAULT 0,
  gift_damaged integer NOT NULL DEFAULT 0,
  revenue bigint NOT NULL DEFAULT 0,
  cogs bigint,
  damage_cost bigint,
  gift_cost bigint,
  effective_at timestamptz NOT NULL,
  period_id text,
  actor_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS xtn.periods (
  id text PRIMARY KEY,
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED')),
  revision integer NOT NULL DEFAULT 0,
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS xtn.member_periods (
  id text PRIMARY KEY,
  member_id text NOT NULL,
  period_id text NOT NULL,
  extension_until timestamptz,
  extension_reason text,
  complete boolean NOT NULL DEFAULT false,
  completed_at timestamptz,
  target_revenue bigint,
  group_name text NOT NULL DEFAULT 'Chưa phân nhóm',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS xtn.commands (
  id text PRIMARY KEY,
  request_hash text,
  result jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS xtn.audit_events (
  id text PRIMARY KEY,
  actor_id text,
  action text,
  source_id text,
  reason text,
  after jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS xtn.statements (
  id text PRIMARY KEY,
  transaction_date timestamptz NOT NULL,
  type text NOT NULL CHECK (type IN ('IN', 'OUT')),
  amount bigint NOT NULL,
  partner_name text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  reference text NOT NULL,
  tags text[] NOT NULL DEFAULT '{}'::text[],
  voided boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS xtn.tags (
  id text PRIMARY KEY,
  name text NOT NULL,
  color text NOT NULL DEFAULT 'green',
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS xtn.groups (
  id text PRIMARY KEY,
  name text NOT NULL UNIQUE,
  color text NOT NULL DEFAULT 'green',
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS xtn.tasks (
  id text PRIMARY KEY,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  -- Legacy single-assignee column. New assignments live in task_assignees.
  assignee_id text,
  creator_id text,
  status text NOT NULL DEFAULT 'TODO' CHECK (status IN ('TODO', 'IN_PROGRESS', 'REVIEW', 'DONE')),
  priority text NOT NULL DEFAULT 'MEDIUM' CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH')),
  due_date timestamptz,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS xtn.task_assignees (
  task_id text NOT NULL,
  user_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (task_id, user_id)
);

CREATE TABLE IF NOT EXISTS xtn.system_guards (
  id text PRIMARY KEY,
  revision integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS xtn.kpi_phases (
  id text PRIMARY KEY,
  start_period text NOT NULL,
  end_period text NOT NULL,
  weekly_target bigint NOT NULL,
  reason text NOT NULL,
  created_by text,
  revision integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (start_period <= end_period)
);

CREATE TABLE IF NOT EXISTS xtn.kpi_snapshots (
  period_id text PRIMARY KEY,
  weekly_target bigint NOT NULL,
  phase_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS xtn.order_weeks (
  id text PRIMARY KEY,
  week_number integer NOT NULL UNIQUE CHECK (week_number > 0),
  start_date date NOT NULL UNIQUE,
  end_date date NOT NULL,
  revision integer NOT NULL DEFAULT 0,
  locked boolean NOT NULL DEFAULT false,
  locked_at timestamptz,
  locked_by text,
  lock_reason text,
  reopened boolean NOT NULL DEFAULT false,
  reopened_at timestamptz,
  reopened_by text,
  reopen_reason text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (start_date <= end_date)
);
ALTER TABLE xtn.order_weeks ADD COLUMN IF NOT EXISTS locked boolean NOT NULL DEFAULT false;
ALTER TABLE xtn.order_weeks ADD COLUMN IF NOT EXISTS locked_at timestamptz;
ALTER TABLE xtn.order_weeks ADD COLUMN IF NOT EXISTS locked_by text;
ALTER TABLE xtn.order_weeks ADD COLUMN IF NOT EXISTS lock_reason text;
ALTER TABLE xtn.order_weeks ADD COLUMN IF NOT EXISTS reopened boolean NOT NULL DEFAULT false;
ALTER TABLE xtn.order_weeks ADD COLUMN IF NOT EXISTS reopened_at timestamptz;
ALTER TABLE xtn.order_weeks ADD COLUMN IF NOT EXISTS reopened_by text;
ALTER TABLE xtn.order_weeks ADD COLUMN IF NOT EXISTS reopen_reason text;

CREATE TABLE IF NOT EXISTS xtn.order_week_logs (
  id text PRIMARY KEY,
  week_id text NOT NULL,
  week_number integer NOT NULL,
  week_start date NOT NULL,
  week_end date NOT NULL,
  action text NOT NULL CHECK (action IN (
    'LOCK', 'UNLOCK',
    'ORDER_CREATE', 'ORDER_AMEND', 'ORDER_STATUS', 'ORDER_PACK',
    'ORDER_RECEIVE', 'ORDER_RECEIPT_ADJUST', 'ORDER_SHORT_CLOSE',
    'ORDER_RECEIPT_VOID', 'ORDER_ARCHIVE', 'ORDER_RESTORE'
  )),
  actor_id text,
  actor_name text NOT NULL DEFAULT '',
  reason text,
  order_id text,
  member_id text,
  member_name text NOT NULL DEFAULT '',
  before jsonb,
  after jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Initial numbered order weeks requested for the 2026-2027 campaign. The
-- marker keeps later admin edits/deletions from being overwritten on redeploy.
INSERT INTO xtn.order_weeks (id, week_number, start_date, end_date, revision)
SELECT substr(md5('xtn-order-week-' || w.week_number), 1, 24),
       w.week_number, w.start_date, w.end_date, 0
  FROM (VALUES
    (1, DATE '2026-12-07', DATE '2026-12-13'),
    (2, DATE '2026-12-14', DATE '2026-12-20'),
    (3, DATE '2026-12-21', DATE '2026-12-27'),
    (4, DATE '2026-12-28', DATE '2027-01-03'),
    (5, DATE '2027-01-04', DATE '2027-01-10'),
    (6, DATE '2027-01-11', DATE '2027-01-17'),
    (7, DATE '2027-01-18', DATE '2027-01-24')
  ) AS w(week_number, start_date, end_date)
 WHERE NOT EXISTS (
   SELECT 1 FROM xtn.system_guards WHERE id = 'order-weeks-seed-v1'
 )
ON CONFLICT DO NOTHING;
INSERT INTO xtn.system_guards (id, revision) VALUES ('order-weeks-seed-v1', 1)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS xtn.app_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  revision integer NOT NULL DEFAULT 0,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- The seasonal Noel layer is enabled by default so existing seasonal behavior
-- is preserved until an admin turns it off in Cấu hình.
INSERT INTO xtn.app_settings (key, value, revision)
VALUES ('features.noel.enabled', 'true'::jsonb, 0)
ON CONFLICT (key) DO NOTHING;

-- Additive migrations for databases created before these columns existed.
ALTER TABLE xtn.users ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE xtn.products ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 0;
ALTER TABLE xtn.products ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE xtn.products ADD COLUMN IF NOT EXISTS deleted_by text;
ALTER TABLE xtn.products ADD COLUMN IF NOT EXISTS delete_reason text;
UPDATE xtn.products SET revision = 1 WHERE revision = 0;
ALTER TABLE xtn.orders ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE xtn.orders ADD COLUMN IF NOT EXISTS deleted_by text;
ALTER TABLE xtn.orders ADD COLUMN IF NOT EXISTS delete_reason text;
ALTER TABLE xtn.orders ADD COLUMN IF NOT EXISTS packed_at timestamptz;
ALTER TABLE xtn.orders ADD COLUMN IF NOT EXISTS packed_by text;
ALTER TABLE xtn.orders ADD COLUMN IF NOT EXISTS approved_at timestamptz;
ALTER TABLE xtn.orders ADD COLUMN IF NOT EXISTS gifts jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE xtn.orders ADD COLUMN IF NOT EXISTS order_week_id text;
ALTER TABLE xtn.orders ADD COLUMN IF NOT EXISTS order_week_number integer;
ALTER TABLE xtn.orders ADD COLUMN IF NOT EXISTS order_week_start date;
ALTER TABLE xtn.orders ADD COLUMN IF NOT EXISTS order_week_end date;
ALTER TABLE xtn.orders ADD COLUMN IF NOT EXISTS order_week_selected boolean NOT NULL DEFAULT false;
ALTER TABLE xtn.orders DROP CONSTRAINT IF EXISTS orders_status_check;
ALTER TABLE xtn.orders ADD CONSTRAINT orders_status_check CHECK (status IN ('PENDING', 'APPROVED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'RECEIVED_SHORT', 'REJECTED', 'CANCELLED'));

-- Orders created with the new "choose order week" flow store an explicit week
-- selection. Older orders created through the legacy UI only sent
-- intendedPeriodId; identify those new selections from their creation audit
-- snapshot so the legacy correction below does not rewrite them.
WITH selected_audit AS (
  SELECT DISTINCT ON (a.source_id)
         a.source_id, a.after
    FROM xtn.audit_events a
   WHERE a.action LIKE 'order.create%'
     AND COALESCE(a.after->>'orderWeekId', '') <> ''
   ORDER BY a.source_id, a.created_at ASC
)
UPDATE xtn.orders o
   SET order_week_selected = true,
       order_week_id = s.after->>'orderWeekId',
       order_week_number = COALESCE(
         (s.after->>'orderWeekNumber')::int,
         ow.week_number
       ),
       order_week_start = COALESCE(
         (s.after->>'orderWeekStart')::date,
         ow.start_date
       ),
       order_week_end = COALESCE(
         (s.after->>'orderWeekEnd')::date,
         ow.end_date
       )
  FROM selected_audit s
  LEFT JOIN xtn.order_weeks ow ON ow.id = s.after->>'orderWeekId'
 WHERE o.id = s.source_id
   AND o.order_week_selected = false;

-- Legacy orders were grouped by the Saturday-before through Friday window:
-- Saturday/Sunday placements belong to the upcoming Monday week. Re-derive old
-- (not explicitly selected) orders with that rule so members who ordered on the
-- weekend for the next week are not reported as not ordered / below KPI.
UPDATE xtn.orders o
   SET order_week_id = NULL,
       order_week_number = NULL,
       order_week_start = NULL,
       order_week_end = NULL
 WHERE o.order_week_selected = false
   AND (
     o.order_week_id IS NOT NULL
     OR o.order_week_number IS NOT NULL
     OR o.order_week_start IS NOT NULL
     OR o.order_week_end IS NOT NULL
   );
UPDATE xtn.orders o
   SET order_week_id = ow.id,
       order_week_number = ow.week_number,
       order_week_start = ow.start_date,
       order_week_end = ow.end_date
  FROM xtn.order_weeks ow
 WHERE o.order_week_selected = false
   AND ow.start_date = date_trunc(
         'week',
         (o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh') + interval '2 days'
       )::date;
UPDATE xtn.orders o
   SET approved_at = COALESCE(
     (SELECT min(a.created_at)
        FROM xtn.audit_events a
       WHERE a.action = 'order.status:' || o.id
         AND a.after->>'status' = 'APPROVED'),
     CASE
       WHEN o.status IN ('APPROVED', 'PARTIALLY_RECEIVED', 'RECEIVED')
         THEN o.created_at
       ELSE NULL
     END
   )
 WHERE o.approved_at IS NULL
   AND o.status IN ('APPROVED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED')
   AND (
     o.status IN ('APPROVED', 'PARTIALLY_RECEIVED', 'RECEIVED')
     OR EXISTS (
       SELECT 1 FROM xtn.audit_events a
        WHERE a.action = 'order.status:' || o.id
          AND a.after->>'status' = 'APPROVED'
     )
   );

-- Move legacy single assignees into the task_assignees join table once, then
-- clear the old column so re-running the migration cannot re-add removed
-- assignees.
INSERT INTO xtn.task_assignees (task_id, user_id)
SELECT id, assignee_id FROM xtn.tasks WHERE assignee_id IS NOT NULL
ON CONFLICT DO NOTHING;
UPDATE xtn.tasks SET assignee_id = NULL WHERE assignee_id IS NOT NULL;

-- Store-owner accounts (ADMIN) are not team members. Clear legacy group
-- assignments and keep an audit trail of what was removed.
WITH targets AS (
  SELECT id, username, name, group_name
    FROM xtn.users
   WHERE role = 'ADMIN' AND group_name <> ''
),
cleared AS (
  UPDATE xtn.users u
     SET group_name = '', updated_at = now()
    FROM targets t
   WHERE u.id = t.id
   RETURNING u.id
)
INSERT INTO xtn.audit_events (id, actor_id, action, source_id, reason, after)
SELECT md5('admin-group-clear:' || c.id || ':' || clock_timestamp()::text),
       NULL,
       'user.group-clear',
       c.id,
       'Tài khoản chủ cửa hàng không thuộc ban/nhóm',
       jsonb_build_object(
         'id', t.id,
         'username', t.username,
         'name', t.name,
         'role', 'ADMIN',
         'group', '',
         'previousGroup', t.group_name
       )
  FROM cleared c
  JOIN targets t ON t.id = c.id;

CREATE INDEX IF NOT EXISTS users_role_created_idx ON xtn.users (role, created_at, id);
CREATE INDEX IF NOT EXISTS users_active_idx ON xtn.users (active);
CREATE INDEX IF NOT EXISTS users_deleted_idx ON xtn.users (deleted_at) WHERE deleted_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS products_created_idx ON xtn.products (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS products_inventory_version_idx ON xtn.products (inventory_version);
CREATE INDEX IF NOT EXISTS products_deleted_idx ON xtn.products (deleted_at DESC, id DESC) WHERE deleted_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS product_revisions_product_idx ON xtn.product_revisions (product_id, revision DESC, id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS product_revisions_version_idx ON xtn.product_revisions (product_id, revision);
CREATE INDEX IF NOT EXISTS gift_items_active_idx ON xtn.gift_items (active, name, id);
CREATE INDEX IF NOT EXISTS gift_items_deleted_idx ON xtn.gift_items (deleted_at DESC, id DESC) WHERE deleted_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS orders_member_created_idx ON xtn.orders (member_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS orders_active_member_name_idx ON xtn.orders (member_name, created_at DESC, id DESC) WHERE deleted_at IS NULL AND schema_version = 1;
CREATE INDEX IF NOT EXISTS orders_status_idx ON xtn.orders (status);
CREATE INDEX IF NOT EXISTS orders_intended_status_idx ON xtn.orders (intended_period_id, status);
CREATE INDEX IF NOT EXISTS orders_created_idx ON xtn.orders (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS orders_approved_idx ON xtn.orders (approved_at);
CREATE INDEX IF NOT EXISTS orders_order_week_idx ON xtn.orders (order_week_start, status);
CREATE INDEX IF NOT EXISTS orders_order_week_id_idx ON xtn.orders (order_week_id);
CREATE INDEX IF NOT EXISTS orders_deleted_idx ON xtn.orders (deleted_at DESC, id DESC) WHERE deleted_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS receipts_member_effective_idx ON xtn.receipts (member_id, effective_at);
CREATE INDEX IF NOT EXISTS receipts_order_idx ON xtn.receipts (order_id);
CREATE INDEX IF NOT EXISTS receipts_product_idx ON xtn.receipts (product_id);
CREATE INDEX IF NOT EXISTS receipt_voids_order_idx ON xtn.receipt_voids (order_id);
CREATE INDEX IF NOT EXISTS order_receipt_logs_created_idx ON xtn.order_receipt_logs (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS order_receipt_logs_order_idx ON xtn.order_receipt_logs (order_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS order_week_logs_created_idx ON xtn.order_week_logs (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS order_week_logs_week_idx ON xtn.order_week_logs (week_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS order_week_logs_order_idx ON xtn.order_week_logs (order_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS reports_member_period_idx ON xtn.reports (member_id, period_id);
CREATE INDEX IF NOT EXISTS reports_status_idx ON xtn.reports (period_id, status);
CREATE INDEX IF NOT EXISTS reports_created_idx ON xtn.reports (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS movements_member_effective_idx ON xtn.movements (member_id, effective_at, id);
CREATE INDEX IF NOT EXISTS movements_source_kind_idx ON xtn.movements (source_id, kind);
CREATE INDEX IF NOT EXISTS movements_lot_idx ON xtn.movements (lot_id);
CREATE INDEX IF NOT EXISTS movements_period_id_idx ON xtn.movements (period_id);
CREATE INDEX IF NOT EXISTS movements_kind_effective_idx ON xtn.movements (kind, effective_at);
CREATE INDEX IF NOT EXISTS member_periods_member_idx ON xtn.member_periods (member_id, period_id);
CREATE INDEX IF NOT EXISTS member_periods_period_idx ON xtn.member_periods (period_id);
CREATE INDEX IF NOT EXISTS periods_status_idx ON xtn.periods (status);
CREATE INDEX IF NOT EXISTS statements_created_idx ON xtn.statements (created_at DESC, id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS statements_reference_idx ON xtn.statements (reference);
CREATE INDEX IF NOT EXISTS statements_tags_idx ON xtn.statements USING gin (tags);
CREATE INDEX IF NOT EXISTS tags_created_idx ON xtn.tags (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS tasks_created_idx ON xtn.tasks (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS task_assignees_user_idx ON xtn.task_assignees (user_id, task_id);
CREATE INDEX IF NOT EXISTS audit_created_idx ON xtn.audit_events (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS commands_created_idx ON xtn.commands (created_at);
CREATE INDEX IF NOT EXISTS kpi_phases_period_idx ON xtn.kpi_phases (start_period, end_period);
CREATE INDEX IF NOT EXISTS kpi_snapshots_created_idx ON xtn.kpi_snapshots (created_at DESC);
