const {
  z,
  id,
  qty,
  money,
  text,
  timestamp,
  week,
} = require("../domain/policy");
const itemLine = z
  .object({
    productId: id,
    quantity: qty.refine((v) => v > 0, "Số lượng phải dương"),
  })
  .strict();
const items = z.array(itemLine).min(1).max(100);
const orderItems = z.array(itemLine).max(100);
const version = z.number().int().min(0);
const imageUrl = z
  .string()
  .max(1000)
  .refine(
    (value) => value === "" || /^https?:\/\//i.test(value),
    "URL ảnh phải bắt đầu bằng http:// hoặc https://",
  );
const product = z
  .object({
    name: text,
    price: money,
    unitCost: money.nullable().default(null),
    openingStock: qty,
    category: z.string().max(100).default(""),
    image: imageUrl.default(""),
  })
  .strict();
const productUpdate = z
  .object({
    name: text.optional(),
    price: money.optional(),
    unitCost: money.nullable().optional(),
    category: z.string().max(100).optional(),
    image: imageUrl.optional(),
    active: z.boolean().optional(),
  })
  .strict();
const productDelete = z
  .object({
    reason: text,
    version,
    writeOffStock: z.boolean().default(false),
  })
  .strict();
const productRestore = z
  .object({ reason: text.optional(), version })
  .strict();
const giftItem = z.object({ name: text }).strict();
const giftItemUpdate = z
  .object({
    name: text.optional(),
    active: z.boolean().optional(),
    version,
  })
  .strict()
  .refine((value) => value.name !== undefined || value.active !== undefined, {
    message: "Cần tên hoặc trạng thái quà tặng kèm",
  });
const giftItemDelete = z
  .object({ version, reason: text.optional() })
  .strict();
const giftItemRestore = z
  .object({ version, reason: text.optional() })
  .strict();
const giftLine = z
  .object({
    giftItemId: id.nullable().optional(),
    giftName: text.optional(),
    quantity: qty.refine((v) => v > 0, "Số lượng quà tặng phải dương"),
  })
  .strict()
  .refine((value) => !!value.giftItemId || !!value.giftName, {
    message: "Cần chọn quà tặng kèm trong danh mục",
  });
const gifts = z.array(giftLine).max(100).default([]);
const order = z
  .object({
    items: orderItems,
    gifts,
    orderWeekId: id.optional(),
    intendedPeriodId: week.optional(),
  })
  .strict()
  .refine((value) => !!value.orderWeekId || !!value.intendedPeriodId, {
    message: "Cần chọn tuần đặt hàng",
  });
const orderDelete = z.object({ reason: text }).strict();
const orderRestore = z.object({ reason: text.optional() }).strict();
const orderUpdate = z
  .object({
    items: orderItems,
    gifts: z.array(giftLine).max(100).optional(),
    version,
    orderWeekId: id.optional(),
  })
  .strict();
const orderWeek = z
  .object({
    weekNumber: z.number().int().min(1).max(999),
    startDate: week,
    endDate: z.iso.date(),
    reason: text.optional(),
  })
  .strict();
const orderWeekUpdate = z
  .object({
    version,
    weekNumber: z.number().int().min(1).max(999).optional(),
    startDate: week.optional(),
    endDate: z.iso.date().optional(),
    reason: text.optional(),
  })
  .strict();
const orderWeekDelete = z
  .object({ version, reason: text.optional() })
  .strict();
const orderWeekLock = z
  .object({ locked: z.boolean(), version, reason: text.optional() })
  .strict();
const orderPacking = z.object({ packed: z.boolean(), version }).strict();
const featureNoel = z.object({ enabled: z.boolean(), version }).strict();
const receipt = z
  .object({ items: orderItems, version, effectiveAt: timestamp })
  .strict();
const receiptAdjustItem = z
  .object({ productId: id, receivedQuantity: qty })
  .strict();
const receiptAdjustment = z
  .object({
    items: z.array(receiptAdjustItem).min(1).max(100),
    version,
    reason: text,
    closeShort: z.boolean().default(false),
    effectiveAt: timestamp.optional(),
  })
  .strict();
const receiptShortClose = z.object({ version, reason: text }).strict();
const receiptCorrection = z
  .object({
    receiptIds: z.array(id).min(1).max(100),
    version,
    reason: text,
  })
  .strict();
const status = z
  .object({ status: z.enum(["APPROVED", "REJECTED", "CANCELLED"]), version })
  .strict();
const memberPeriod = z
  .object({
    memberId: id,
    periodId: week,
    targetRevenue: money.nullable().optional(),
    extensionUntil: z.iso.datetime({ offset: true }).optional(),
    reason: text,
  })
  .strict();
const kpiPhase = z
  .object({
    startPeriod: week,
    endPeriod: week,
    weeklyTarget: money,
    reason: text,
  })
  .strict();
const kpiPhaseUpdate = z
  .object({
    version,
    startPeriod: week.optional(),
    endPeriod: week.optional(),
    weeklyTarget: money.optional(),
    reason: text,
  })
  .strict();
const warehouse = z
  .object({
    damaged: qty.default(0),
    giftGood: qty.default(0),
    giftDamaged: qty.default(0),
    reason: text,
  })
  .strict()
  .refine((v) => v.damaged + v.giftGood + v.giftDamaged > 0);
const password = z
  .string()
  .min(12)
  .max(72)
  .refine(
    (value) => Buffer.byteLength(value, "utf8") <= 72,
    "Mật khẩu vượt 72 byte UTF-8",
  );
const user = z
  .object({
    username: z
      .string()
      .trim()
      .min(3)
      .max(80)
      .regex(/^[\w.-]+$/),
    name: text,
    role: z.enum(["ADMIN", "DISTRIBUTOR"]),
    group: z.string().trim().max(100).default(""),
    password,
  })
  .strict();
const group = z
  .object({
    name: text,
    color: z
      .enum([
        "red",
        "blue",
        "green",
        "yellow",
        "purple",
        "gray",
        "orange",
        "teal",
      ])
      .default("green"),
  })
  .strict();
const task = z
  .object({
    title: text,
    description: z.string().max(2000).default(""),
    assigneeIds: z.array(id).max(50).default([]),
    priority: z.enum(["LOW", "MEDIUM", "HIGH"]).default("MEDIUM"),
    status: z.enum(["TODO", "IN_PROGRESS", "REVIEW", "DONE"]).default("TODO"),
    dueDate: z.iso.datetime({ offset: true }).nullable().default(null),
  })
  .strict();
module.exports = {
  product,
  productUpdate,
  productDelete,
  productRestore,
  giftItem,
  giftItemUpdate,
  giftItemDelete,
  giftItemRestore,
  giftLine,
  gifts,
  order,
  orderUpdate,
  orderWeek,
  orderWeekUpdate,
  orderWeekDelete,
  orderWeekLock,
  orderPacking,
  featureNoel,
  orderDelete,
  orderRestore,
  receipt,
  receiptAdjustment,
  receiptShortClose,
  receiptCorrection,
  status,
  memberPeriod,
  kpiPhase,
  kpiPhaseUpdate,
  warehouse,
  user,
  group,
  task,
  version,
  items,
  password,
};
