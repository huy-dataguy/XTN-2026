export type ProposalStatus =
  | "OPEN"
  | "CONFIRMING"
  | "CONFIRMED"
  | "REJECTED"
  | "EXPIRED"
  | "FAILED"
  | "CONSUMED";

export type OrderDraftItem = {
  productId: string;
  productName?: string;
  quantity: number;
  unitPrice?: number;
  lineTotal?: number;
};

export type OrderDraftGift = {
  giftItemId?: string | null;
  giftName?: string;
  quantity: number;
};

export type OrderDraftPayload = {
  operationId?: string;
  method?: string;
  path?: string;
  orderWeekId: string;
  orderWeekNumber?: number;
  orderWeekStart?: string;
  orderWeekEnd?: string;
  items: OrderDraftItem[];
  gifts?: OrderDraftGift[];
  totalAmount?: number;
  warnings?: string[];
  submitBody: {
    orderWeekId: string;
    items: { productId: string; quantity: number }[];
    gifts?: unknown[];
  };
};

export type ActionPayload = {
  operationId: string;
  method: string;
  path: string;
  pathParams?: Record<string, unknown>;
  query?: Record<string, unknown>;
  body?: Record<string, unknown>;
  title?: string;
  summary?: string;
  destructive?: boolean;
  confirmation?: string;
  notes?: string;
};

export type Proposal = {
  proposalId: string;
  sessionId?: string | null;
  operationId: string;
  kind: "order_draft" | "action" | string;
  title: string;
  status: ProposalStatus;
  expiresAt?: string;
  createdAt?: string;
  payload: OrderDraftPayload | ActionPayload | Record<string, unknown>;
  result?: unknown;
  error?: { code?: string; message?: string } | null;
};

export type ChatStep = {
  id: string;
  tool?: string;
  operationId?: string | null;
  label: string;
  status: "running" | "done" | "error";
  durationMs?: number;
};

export type ChatError = {
  code: string;
  message: string;
  retryable?: boolean;
};

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  steps?: ChatStep[];
  proposals?: Proposal[];
  pending?: boolean;
  error?: ChatError | null;
  refused?: boolean;
  createdAt?: string;
};

export type SessionSummary = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
};

export type UsageInfo = {
  day: string;
  requests: number;
  requestLimit: number;
  tokens: number;
  tokenLimit: number;
  blocked: number;
  rateLimitPerMinute: number;
  remainingRequests: number;
  remainingTokens: number;
  maxMessageChars: number;
  proposalTtlMinutes: number;
};

export type PresenceInfo = {
  onlineUsers: number;
  windowSeconds: number;
};

export type ServerMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  proposals?: Proposal[];
};

export type AssistantEvent =
  | { type: "meta"; messageId: string; sessionId: string }
  | { type: "token"; text: string }
  | {
      type: "step";
      id: string;
      tool?: string;
      operationId?: string | null;
      label: string;
      status: "running" | "done" | "error";
      durationMs?: number;
    }
  | { type: "proposal"; proposal: Proposal }
  | { type: "ui"; action: string; payload: Record<string, unknown> }
  | { type: "done"; messageId: string; finishReason?: string }
  | { type: "error"; code: string; message: string; retryable?: boolean };

export type OrderDraftSeed = {
  proposalId?: string;
  orderWeekId: string;
  items: { productId: string; quantity: number }[];
  gifts?: OrderDraftGift[];
};

export type PageBridgeControls = {
  setTab?: (tab: string) => void;
  setSearch?: (query: string) => void;
  openDraft?: (draft: OrderDraftSeed) => void;
};

export type OrdersBridgeControls = PageBridgeControls;

export type OrdersView =
  | "pending"
  | "preparing"
  | "delivering"
  | "received"
  | "missing"
  | "kpi"
  | "summary"
  | "gifts"
  | "logs";

export type AdminAssistantMember = {
  userId: string;
  todayRequests: number;
  todayTokens: number;
  todayBlocked: number;
  rangeRequests: number;
  rangeInputTokens: number;
  rangeOutputTokens: number;
  rangeTokens: number;
  rangeBlocked: number;
  sessions: number;
  messages: number;
  lastActiveAt: string | null;
  customRequestLimit: number | null;
  customTokenLimit: number | null;
  requestLimit: number;
  tokenLimit: number;
  quotaUpdatedAt: string | null;
  quotaUpdatedBy: string | null;
};

export type AdminAssistantOverview = {
  days: number;
  fromDay: string;
  toDay: string;
  defaults: {
    dailyRequestLimit: number;
    dailyTokenLimit: number;
    rateLimitPerMinute: number;
  };
  totals: {
    sessions: number;
    messages: number;
    activeUsers: number;
    rangeRequests: number;
    rangeTokens: number;
    rangeBlocked: number;
    todayRequests: number;
    todayTokens: number;
    todayBlocked: number;
  };
  members: AdminAssistantMember[];
  events: {
    status: string;
    guardResult: string | null;
    count: number;
    tokens: number;
  }[];
};

export type AdminAssistantSession = {
  id: string;
  ownerUserId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
  userMessages: number;
  lastMessage: string;
};

export type AdminAssistantSessionPage = {
  items: AdminAssistantSession[];
  total: number;
  offset: number;
  limit: number;
  hasMore: boolean;
};

export type AdminAssistantMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  refused: boolean;
  layer: string | null;
  proposals: Proposal[];
};

export type AdminAssistantSessionDetail = {
  session: {
    id: string;
    ownerUserId: string;
    title: string;
    createdAt: string;
    updatedAt: string;
    deleted: boolean;
  };
  messages: AdminAssistantMessage[];
};

export type AdminAssistantQuota = {
  userId: string;
  dailyRequestLimit: number | null;
  dailyTokenLimit: number | null;
  requestLimit: number;
  tokenLimit: number;
};
