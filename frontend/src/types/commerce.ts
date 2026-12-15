// 상품·결제·구독·권한·사용량 원장·통화 세션·관리자 감사 로그 공통 타입 정의

export type ProductType =
  | "one_time_time"
  | "one_time_count"
  | "one_time_split"
  | "subscription"
  | "season_pass";

export type BillingCycle = "none" | "monthly" | "yearly";

export type PaymentProviderId = "mock" | "pg" | "apple_iap" | "google_play";

export type ClientPlatform = "web" | "ios" | "android";

export type OrderStatus =
  | "created"
  | "pending"
  | "paid"
  | "failed"
  | "cancelled"
  | "refunded";

export type PaymentStatus =
  | "pending"
  | "approved"
  | "failed"
  | "cancelled"
  | "refunded";

export type SubscriptionStatus =
  | "active"
  | "past_due"
  | "cancel_at_period_end"
  | "cancelled"
  | "expired";

export type EntitlementStatus = "active" | "revoked" | "expired";

export type CallSessionStatus =
  | "issued"
  | "connected"
  | "conversation_started"
  | "ended"
  | "failed"
  | "abandoned";

export interface Product {
  id: string;
  code: string;
  name: string;
  subtitle: string;
  description: string;
  productType: ProductType;
  priceAmount: number;
  currency: string;
  priceStatus: "tentative" | "confirmed";
  grantSeconds: number;
  grantCallCount: number;
  validityDays: number | null;
  billingCycle: BillingCycle;
  seasonEndAt: string | null;
  premiumContent: boolean;
  /** 산타 편지 횟수 (009) */
  grantLetterCount: number;
  /** 편지지 등급: 0 클래식 · 1 황금 왁스실 · 2 오로라 특급 */
  letterThemeRank: number;
  features: string[];
  termsSummary: string;
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface OrderCouponSnapshot {
  id: string;
  couponName: string;
  discountPercent: number;
}

export interface Order {
  id: string;
  orderNo: string;
  userId: string;
  productId: string;
  productSnapshot: Partial<Product>;
  amount: number;
  originalAmount?: number;
  discountAmount?: number;
  couponId?: string | null;
  couponSnapshot?: OrderCouponSnapshot | null;
  currency: string;
  provider: PaymentProviderId;
  status: OrderStatus;
  isTest: boolean;
  guardianVerifiedAt: string | null;
  idempotencyKey: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CouponPolicy {
  id: string;
  enabled: boolean;
  couponName: string;
  discountPercent: number;
  validDays: number;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export type UserCouponStatus = "available" | "used" | "expired" | "revoked";

export interface UserCouponRecord {
  id: string;
  userId: string;
  policyId: string | null;
  sourceType: "signup_welcome" | "admin_grant";
  couponName: string;
  discountPercent: number;
  status: UserCouponStatus;
  issuedAt: string;
  expiresAt: string;
  usedOrderId: string | null;
  usedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** 관리자 콘솔 목록 표시용 */
  userEmail?: string | null;
}

export interface PaymentRecord {
  id: string;
  orderId: string;
  userId: string;
  provider: PaymentProviderId;
  providerTxId: string | null;
  amount: number;
  currency: string;
  status: PaymentStatus;
  method: string;
  safeMetadata: Record<string, unknown>;
  isTest: boolean;
  approvedAt: string | null;
  failedReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SubscriptionRecord {
  id: string;
  userId: string;
  productId: string;
  productName?: string;
  provider: PaymentProviderId;
  providerSubId: string | null;
  billingCycle: "monthly" | "yearly";
  status: SubscriptionStatus;
  autoRenew: boolean;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  nextBillingAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  isTest: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface EntitlementRecord {
  id: string;
  userId: string;
  sourceType: "order" | "subscription" | "season_pass" | "welcome_trial" | "admin_grant";
  sourceId: string;
  productId: string | null;
  productName?: string;
  entitlementType: "call_time" | "call_count" | "premium_content" | "season_pass";
  status: EntitlementStatus;
  grantedSeconds: number;
  remainingSeconds: number;
  grantedCalls: number;
  remainingCalls: number;
  grantedLetters: number;
  remainingLetters: number;
  letterThemeRank: number;
  startsAt: string;
  expiresAt: string | null;
  isTest: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UsageBalance {
  userId: string;
  availableSeconds: number;
  availableCalls: number;
  hasPremiumContent: boolean;
  /** 남은 산타 편지 수 */
  availableLetters: number;
  /** 쓸 수 있는 가장 높은 편지지 등급: 0 클래식 · 1 황금 왁스실 · 2 오로라 특급 */
  letterThemeRank: number;
  activeSeasonPassUntil: string | null;
  updatedAt: string;
}

export interface UsageLedgerEntry {
  id: string;
  userId: string;
  deltaSeconds: number;
  deltaCalls: number;
  balanceAfterSeconds: number;
  balanceAfterCalls: number;
  reason:
    | "welcome_grant"
    | "purchase_grant"
    | "subscription_renewal"
    | "call_deduction"
    | "refund_revoke"
    | "expiry_revoke"
    | "admin_adjust";
  referenceType: string;
  referenceId: string;
  idempotencyKey: string;
  note: string;
  isTest: boolean;
  createdAt: string;
}

export interface CallSessionRecord {
  id: string;
  userId: string;
  roomName: string;
  avatarProvider: string;
  status: CallSessionStatus;
  allowedSecondsAtStart: number;
  startedAt: string | null;
  conversationStartedAt: string | null;
  lastHeartbeatAt: string | null;
  endedAt: string | null;
  serverMeasuredSeconds: number;
  billedSeconds: number;
  billedCalls: number;
  estimatedApiCostKrw: number;
  deductedAt: string | null;
  endReason: string | null;
  isTest: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RefundRecord {
  id: string;
  orderId: string;
  paymentId: string | null;
  userId: string;
  amount: number;
  currency: string;
  reason: string;
  status: "requested" | "completed" | "rejected";
  revokedSeconds: number;
  revokedCalls: number;
  providerRefundId: string | null;
  isTest: boolean;
  createdAt: string;
  updatedAt: string;
  /** 관리자 콘솔 검토용 보강 필드 (DB 조회 시 선택적으로 채움) */
  orderNo?: string;
  productName?: string;
  orderAmount?: number;
  userEmail?: string | null;
  remainingSeconds?: number;
  remainingLetters?: number;
  usedCallSeconds?: number;
  writtenLettersCount?: number;
}

export interface AdminAuditLog {
  id: string;
  actorId: string;
  action: string;
  targetType: string;
  targetId: string;
  beforeJson: string | null;
  afterJson: string | null;
  createdAt: string;
}

export interface SantaLetterRecord {
  id: string;
  userId: string;
  childName: string;
  childAge: string;
  childMessage: string;
  santaReply: string;
  theme: string;
  isPremiumTheme: boolean;
  createdAt: string;
}

export interface UserCommerceSummary {
  user: {
    id: string;
    displayName: string;
    platform: ClientPlatform;
    country: string;
  };
  balance: UsageBalance;
  entitlements: EntitlementRecord[];
  coupons: UserCouponRecord[];
  subscriptions: SubscriptionRecord[];
  orders: Order[];
  payments: PaymentRecord[];
  refunds: RefundRecord[];
  ledger: UsageLedgerEntry[];
  callSessions: CallSessionRecord[];
  availableProviders: Array<{
    id: PaymentProviderId;
    label: string;
    configured: boolean;
    isTestOnly: boolean;
    managementUrl?: string;
  }>;
  mockPaymentAllowed: boolean;
}
