export type Role = "ADMIN" | "DISTRIBUTOR";
export interface AppConfig {
  features: { gifts: boolean; noel: boolean };
}
export interface NoelFeatureSetting {
  enabled: boolean;
  revision: number;
  updatedBy: string | null;
  updatedAt: string | null;
}
export interface FeatureSettings {
  noel: NoelFeatureSetting;
}
export interface User {
  id: string;
  username: string;
  name: string;
  role: Role;
  group?: string;
  active: boolean;
}
export interface Product {
  id: string;
  name: string;
  price: number;
  unitCost: number | null;
  stock: number | null;
  onHand?: number;
  reserved: number;
  damagedOnHand: number;
  active: boolean;
  needsMigration: boolean;
  category: string;
  image: string;
  version: number;
  deletedAt: string | null;
  deletedBy: string | null;
  deleteReason: string | null;
  receiptCount: number | null;
}
export interface ProductSnapshot {
  name: string;
  price: number;
  unitCost: number | null;
  onHand: number;
  damagedOnHand: number;
  reserved: number;
  active: boolean;
  inventoryVersion: number | null;
  category: string;
  image: string;
  deletedAt: string | null;
}
export type ProductRevisionAction =
  | "CREATE"
  | "UPDATE"
  | "ADJUST"
  | "ACTIVITY"
  | "DELETE"
  | "RESTORE";
export interface ProductRevision {
  id: string;
  productId: string;
  revision: number;
  action: ProductRevisionAction;
  actorId: string | null;
  actorName: string | null;
  reason: string | null;
  snapshot: ProductSnapshot;
  createdAt: string;
}
export interface OrderLine {
  productId: string;
  productName: string;
  quantity: number;
  receivedQuantity: number;
  price: number;
  unitCost: number | null;
}
export interface GiftItem {
  id: string;
  name: string;
  active: boolean;
  revision: number;
  deletedAt: string | null;
  deletedBy: string | null;
  deleteReason: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface OrderGift {
  giftItemId: string | null;
  giftName: string;
  quantity: number;
}
export interface OrderWeek {
  id: string;
  weekNumber: number;
  startDate: string;
  endDate: string;
  revision: number;
  locked: boolean;
  autoLocked?: boolean;
  reopened?: boolean;
  lockedAt?: string | null;
  lockedBy?: string | null;
  lockReason?: string | null;
  reopenedAt?: string | null;
  reopenedBy?: string | null;
  reopenReason?: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}
export type OrderWeekLogAction =
  | "LOCK"
  | "UNLOCK"
  | "ORDER_CREATE"
  | "ORDER_AMEND"
  | "ORDER_STATUS"
  | "ORDER_PACK"
  | "ORDER_RECEIVE"
  | "ORDER_RECEIPT_ADJUST"
  | "ORDER_SHORT_CLOSE"
  | "ORDER_RECEIPT_VOID"
  | "ORDER_ARCHIVE"
  | "ORDER_RESTORE";
export interface OrderWeekLogSnapshot {
  id?: string;
  status?: string;
  memberName?: string;
  totalAmount?: number;
  version?: number;
  items?: {
    productId: string;
    productName: string;
    quantity: number;
    receivedQuantity?: number;
    price?: number;
  }[];
  gifts?: {
    giftItemId?: string | null;
    giftName: string;
    quantity: number;
  }[];
  locked?: boolean;
  autoLocked?: boolean;
  reopened?: boolean;
}
export interface OrderWeekLog {
  id: string;
  weekId: string;
  weekNumber: number;
  weekStart: string;
  weekEnd: string;
  action: OrderWeekLogAction;
  actorId: string | null;
  actorName: string;
  reason: string | null;
  orderId: string | null;
  memberId: string | null;
  memberName: string;
  before: OrderWeekLogSnapshot | null;
  after: OrderWeekLogSnapshot | null;
  createdAt: string;
}
export interface Order {
  id: string;
  memberId: string;
  memberName: string;
  intendedPeriodId: string;
  orderWeekId?: string | null;
  orderWeekNumber?: number | null;
  orderWeekStart?: string | null;
  orderWeekEnd?: string | null;
  items: OrderLine[];
  gifts: OrderGift[];
  totalAmount: number;
  orderedQuantity?: number;
  receivedQuantity?: number;
  receivedAmount?: number;
  version: number;
  packedAt?: string | null;
  packedBy?: string | null;
  approvedAt?: string | null;
  status:
    | "PENDING"
    | "APPROVED"
    | "PARTIALLY_RECEIVED"
    | "RECEIVED"
    | "RECEIVED_SHORT"
    | "REJECTED"
    | "CANCELLED";
  deletedAt?: string | null;
  deletedBy?: string | null;
  deleteReason?: string | null;
  createdAt: string;
}
export interface OrderStatMember {
  memberId: string;
  memberName: string;
  quantity: number;
  amount: number;
  orders: number;
}
export interface OrderStatProduct {
  productId: string;
  productName: string;
  quantity: number;
  amount: number;
  orders: number;
  members: OrderStatMember[];
}
export interface OrderStatMemberStatus {
  memberId: string;
  memberName: string;
  group: string;
}
export interface OrderStatUnreceivedLine {
  productId: string;
  productName: string;
  quantity: number;
  receivedQuantity: number;
  remainingQuantity: number;
}
export interface OrderStatUnreceivedOrder {
  periodId: string;
  orderId: string;
  memberId: string;
  memberName: string;
  group: string;
  status: "APPROVED" | "PARTIALLY_RECEIVED";
  createdAt: string;
  orderedQuantity: number;
  receivedQuantity: number;
  remainingQuantity: number;
  lines: OrderStatUnreceivedLine[];
}
export interface OrderStatReceivedLine {
  productId: string;
  productName: string;
  quantity: number;
  receivedQuantity: number;
}
export interface OrderStatReceivedOrder {
  periodId: string;
  orderId: string;
  memberId: string;
  memberName: string;
  group: string;
  status: Order["status"];
  archived: boolean;
  createdAt: string;
  receiptCount: number;
  firstReceivedAt: string;
  lastReceivedAt: string;
  receivedWeeks: string[];
  orderedQuantity: number;
  receivedQuantity: number;
  remainingQuantity: number;
  shortfallQuantity?: number;
  lines: OrderStatReceivedLine[];
}
export interface OrderStatKpiOrder {
  periodId?: string;
  weekNumber?: number | null;
  orderId: string;
  amount: number;
  orderedAmount?: number;
  quantity?: number;
  orderedQuantity?: number;
  status: Order["status"];
  createdAt: string;
}
export interface OrderStatKpiCheck {
  memberId: string;
  memberName: string;
  group: string;
  orders: number;
  pendingOrders: number;
  quantity: number;
  amount: number;
  targetRevenue: number | null;
  achievement: number | null;
  belowKpi: boolean;
  orderBreakdown: OrderStatKpiOrder[];
}
export interface OrderStatGiftMember {
  memberId: string;
  memberName: string;
  group: string;
  quantity: number;
  orders: number;
}
export interface OrderStatGift {
  giftItemId: string | null;
  giftName: string;
  custom: boolean;
  quantity: number;
  orders: number;
  members: OrderStatGiftMember[];
}
export interface OrderStatWeek {
  periodId: string;
  weekNumber: number | null;
  weekStartDate: string | null;
  weekEndDate: string | null;
  orders: number;
  members: number;
  quantity: number;
  amount: number;
  eligibleMembers: number;
  orderedMembers: number;
  notOrderedMembers: OrderStatMemberStatus[];
  unreceivedMembers: number;
  unreceivedQuantity: number;
  unreceivedOrders: OrderStatUnreceivedOrder[];
  receivedMembers: number;
  receivedQuantity: number;
  receivedOrders: OrderStatReceivedOrder[];
  products: OrderStatProduct[];
  kpiChecks: OrderStatKpiCheck[];
  checkedKpiMembers: number;
  belowKpiMembers: number;
  giftOrders: number;
  giftMembers: number;
  giftQuantity: number;
  gifts: OrderStatGift[];
}
export interface OrderStatistics {
  from: string;
  to: string;
  asOfRecordedAt: string;
  policy: string;
  totals: {
    orders: number;
    members: number;
    quantity: number;
    amount: number;
    unreceivedOrders: number;
    unreceivedQuantity: number;
    receivedOrders: number;
    receivedMembers: number;
    receivedQuantity: number;
    checkedKpiMembers: number;
    belowKpiMembers: number;
    giftOrders: number;
    giftMembers: number;
    giftQuantity: number;
  };
  weeks: OrderStatWeek[];
  kpiRangeChecks: OrderStatKpiCheck[];
}
export interface Activity {
  lotId: string;
  effectiveAt: string;
  sold: number;
  damaged: number;
  giftGood: number;
  giftDamaged: number;
}
export interface Report {
  id: string;
  memberId: string;
  memberName: string;
  periodId: string;
  lines: Activity[];
  notes: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "SUPERSEDED";
  version: number;
  replacesId?: string;
  submittedAt: string;
}
export interface Lot {
  id: string;
  productId: string;
  productName: string;
  quantity: number;
  price: number;
  unitCost: number | null;
  effectiveAt: string;
  sellable: number;
  damaged: number;
  physical: number;
}
export interface Warehouse extends Product {
  sellable: number | null;
  physical: number | null;
  available: number | null;
}
export interface Receipt {
  id: string;
  orderId: string;
  memberId: string;
  productId: string;
  productName: string;
  quantity: number;
  price: number;
  unitCost: number | null;
  effectiveAt: string;
  voided: boolean;
  voidReason: string | null;
  voidEffectiveAt: string | null;
  voidedAt: string | null;
}
export interface ReceiptLogSnapshot {
  status: Order["status"];
  orderedQuantity: number;
  receivedQuantity: number;
  orderedAmount: number;
  receivedAmount: number;
  items: {
    productId: string;
    productName: string;
    quantity: number;
    receivedQuantity: number;
    price: number;
    receivedAmount: number;
  }[];
}
export interface OrderReceiptLog {
  id: string;
  orderId: string;
  memberId: string;
  memberName: string;
  actorId: string | null;
  actorName: string;
  action: "ADJUST_RECEIPT" | "SHORT_CLOSE" | "VOID_RECEIPT";
  reason: string;
  before: ReceiptLogSnapshot;
  after: ReceiptLogSnapshot;
  orderWeekNumber: number | null;
  orderWeekStart: string | null;
  orderWeekEnd: string | null;
  createdAt: string;
}
export interface Inventory {
  warehouse: Warehouse[];
  lots: Lot[];
}
export interface Balance {
  sellable: number;
  damaged: number;
  physical: number;
}
export interface WeeklyRow {
  memberId: string;
  memberName: string;
  group: string;
  periodId: string;
  revenue: number;
  kpiAmount: number;
  sold: number;
  damaged: number;
  giftGood: number;
  giftDamaged: number;
  contribution: number | null;
  grossProfit: number | null;
  cogs: number | null;
  targetRevenue: number | null;
  globalTargetRevenue: number | null;
  targetSource: "GLOBAL" | "MEMBER" | null;
  achievement: number | null;
  opening: Balance;
  closing: Balance;
  received: number;
  complete: boolean;
  pendingReports: number;
  deadlineAt: string;
  hasExtension: boolean;
  timeliness: string;
  periodStatus: string;
  revision: number;
}
export interface MemberTotal {
  memberId: string;
  memberName: string;
  revenue: number;
  kpiAmount: number;
  sold: number;
  contribution: number | null;
  targetRevenue: number;
  achievement: number | null;
  complete: boolean;
  missingTargets: number;
  closing: Balance;
}
export interface Weekly {
  pagination: {
    offset: number;
    limit: number;
    total: number;
    hasMore: boolean;
  };
  memberTotals: MemberTotal[];
  from: string;
  to: string;
  asOfRecordedAt: string;
  provisional: boolean;
  rows: WeeklyRow[];
  totals: {
    revenue: number;
    kpiAmount: number;
    sold: number;
    contribution: number | null;
    targetRevenue: number;
    missingTargets: number;
    incompleteRows: number;
    achievement: number | null;
  };
}
export interface FundraisingGroup {
  group: string;
  revenue: number;
  kpiAmount: number;
  sold: number;
  orderCount?: number;
  contribution?: number | null;
  targetRevenue: number;
  achievement: number | null;
  memberCount: number;
  participatingMembers: number;
  complete: boolean;
  missingTargets: number;
  rank: number | null;
}
export interface FundraisingMember {
  memberId: string;
  memberName: string;
  group: string;
  groupChanged: boolean;
  groupSnapshotKnown: boolean;
  revenue: number;
  kpiAmount: number;
  sold: number;
  orderCount?: number;
  contribution?: number | null;
  targetRevenue: number;
  achievement: number | null;
  complete: boolean;
  missingTargets: number;
  eligibleWeeks: number;
  activeWeeks: number;
  lastActivePeriodId: string | null;
  rank: number | null;
}
export interface FundraisingWeekMember {
  memberId: string;
  memberName: string;
  group: string;
  revenue: number;
  kpiAmount: number;
  sold: number;
  orderCount?: number;
  contribution?: number | null;
  complete: boolean;
  activity: boolean;
}
export interface FundraisingTotals {
  revenue: number;
  kpiAmount: number;
  sold: number;
  orderCount?: number;
  contribution?: number | null;
  targetRevenue: number;
  achievement: number | null;
  eligibleMembers: number;
  participatingMembers: number;
  completeMembers: number;
  incompleteMembers: number;
  missingTargets: number;
}
export interface FundraisingWeek {
  periodId: string;
  weekNumber?: number | null;
  weekStartDate?: string | null;
  weekEndDate?: string | null;
  status: "OPEN" | "CLOSED";
  revision: number;
  provisional: boolean;
  totals: FundraisingTotals;
  groups: FundraisingGroup[];
  members?: FundraisingWeekMember[];
}
export interface FundraisingOrderItem {
  productId: string;
  productName: string;
  orderedQuantity: number;
  receivedQuantity: number;
  price: number;
  amount: number;
}
export interface FundraisingMemberOrder {
  orderId: string;
  periodId: string;
  status: "RECEIVED" | "RECEIVED_SHORT";
  orderWeekNumber: number | null;
  createdAt: string;
  approvedAt: string | null;
  revenue: number;
  sold: number;
  contribution?: number | null;
  items: FundraisingOrderItem[];
}
export interface FundraisingMemberOrders {
  memberId: string;
  from: string;
  to: string;
  fromDate: string;
  toDate: string;
  totals: {
    revenue: number;
    sold: number;
    orderCount: number;
    contribution?: number | null;
  };
  orders: FundraisingMemberOrder[];
}
export interface Fundraising {
  from: string;
  to: string;
  fromDate: string;
  toDate: string;
  asOfRecordedAt: string;
  calculationVersion: string;
  tiePolicy: string;
  coverage: {
    firstPeriodId: string | null;
    lastPeriodId: string | null;
  };
  orderWeeks?: Array<
    Pick<OrderWeek, "id" | "weekNumber" | "startDate" | "endDate">
  >;
  provisional: boolean;
  totals: FundraisingTotals;
  weeks: FundraisingWeek[];
  groups: FundraisingGroup[];
  members: FundraisingMember[];
}
export interface KpiPhase {
  id: string;
  startPeriod: string;
  endPeriod: string;
  weeklyTarget: number;
  reason: string;
  createdBy: string | null;
  revision: number;
  createdAt: string;
  updatedAt: string;
}
export interface KpiSnapshot {
  periodId: string;
  weeklyTarget: number;
  phaseId: string;
  createdAt: string;
}
export interface KpiOverview {
  from: string;
  to: string;
  phases: KpiPhase[];
  weeks: KpiSnapshot[];
}
export interface TaskAssignee {
  id: string;
  name: string;
}
export interface Task {
  id: string;
  title: string;
  description: string;
  assignees: TaskAssignee[];
  status: "TODO" | "IN_PROGRESS" | "REVIEW" | "DONE";
  priority: "LOW" | "MEDIUM" | "HIGH";
  dueDate: string | null;
}
export interface Tag {
  id: string;
  name: string;
  color: string;
  active: boolean;
}
export interface Group {
  id: string;
  name: string;
  color: string;
}
export interface Statement {
  tags: string[];
  id: string;
  transactionDate: string;
  type: "IN" | "OUT";
  amount: number;
  partnerName: string;
  reference: string;
  description: string;
}
export interface Page<T> {
  items: T[];
  hasMore: boolean;
  offset: number;
  limit: number;
}
