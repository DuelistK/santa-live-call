// PG/인앱결제 독립적 PaymentProvider 인터페이스 및 플랫폼별 확장 타입
import {
  Order,
  PaymentProviderId,
  Product,
  SubscriptionRecord,
} from "@/types/commerce";

export interface PaymentRequestResult {
  provider: PaymentProviderId;
  providerTxId: string;
  checkoutAction:
    | "client_sdk"
    | "redirect_url"
    | "native_iap_sheet"
    | "mock_simulator";
  redirectUrl?: string;
  sdkPayload?: Record<string, unknown>;
}

export interface PaymentVerificationInput {
  order: Order;
  product: Product;
  providerTxId?: string;
  /** Mock 테스트 시나리오 전용 (프로덕션에서는 서버에서 완전 차단) */
  mockOutcome?: "success" | "fail" | "cancel" | "network_disconnect";
  /** iOS StoreKit 2 JWS 트랜잭션 또는 영수증 */
  appleSignedTransaction?: string;
  /** Android Google Play purchaseToken */
  googlePurchaseToken?: string;
  /** 추후 PG사 결제 승인 키(paymentKey 등) */
  pgPaymentKey?: string;
  /** PG사 응답 금액 (서버 DB 주문 금액과 반드시 일치 검증) */
  reportedAmount?: number;
  method?: string;
}

export interface PaymentVerificationResult {
  ok: boolean;
  status: "approved" | "failed" | "cancelled" | "pending";
  providerTxId: string;
  approvedAmount: number;
  currency: string;
  method: string;
  providerSubId?: string;
  failedReason?: string;
  safeMetadata?: Record<string, unknown>;
}

export interface RefundRequestInput {
  order: Order;
  providerTxId: string | null;
  amount: number;
  reason: string;
  /** 같은 환불 재요청을 PG가 한 번만 처리하도록 보내는 멱등 키 */
  idempotencyKey?: string;
}

export interface RefundResult {
  ok: boolean;
  providerRefundId?: string;
  error?: string;
}

export interface SubscriptionSyncResult {
  ok: boolean;
  status?: SubscriptionRecord["status"];
  autoRenew?: boolean;
  nextBillingAt?: string | null;
  currentPeriodEnd?: string;
  managementUrl?: string;
  error?: string;
}

export interface WebhookParseResult {
  verified: boolean;
  eventId: string;
  eventType:
    | "payment.approved"
    | "payment.failed"
    | "payment.cancelled"
    | "payment.refunded"
    | "subscription.renewed"
    | "subscription.renewal_failed"
    | "subscription.cancelled"
    | "subscription.expired"
    | "unknown";
  orderId?: string;
  providerTxId?: string;
  providerSubId?: string;
  amount?: number;
  /** PG 기준 누적 취소 금액 (상점관리자 취소 동기화용) */
  cancelledAmount?: number;
  method?: string;
  reason?: string;
  error?: string;
}

export interface RestoreResult {
  ok: boolean;
  syncedOrders: number;
  syncedSubscriptions: number;
  message: string;
}

export interface PaymentProvider {
  readonly id: PaymentProviderId;
  readonly label: string;
  readonly isTestOnly: boolean;
  readonly managementUrl?: string;

  isConfigured(): boolean;

  /** 상품 조회 시 플랫폼별 매핑 정보(예: App Store Product ID)를 반환할 수 있음 */
  mapProductForProvider?(product: Product): Record<string, unknown>;

  /** 결제 요청 세션 생성 */
  requestPayment(order: Order, product: Product): Promise<PaymentRequestResult>;

  /** 서버 측 결제 진위·금액 검증 및 승인 */
  verifyAndApprovePayment(
    input: PaymentVerificationInput
  ): Promise<PaymentVerificationResult>;

  /** 결제 상태 조회 */
  fetchPaymentStatus(
    providerTxId: string
  ): Promise<{ ok: boolean; status: string; error?: string }>;

  /** 결제 취소 및 환불 요청 */
  cancelOrRefundPayment(input: RefundRequestInput): Promise<RefundResult>;

  /** 정기결제 등록·갱신·동기화·해지 */
  syncSubscription(
    subscription: SubscriptionRecord
  ): Promise<SubscriptionSyncResult>;

  cancelSubscription(
    subscription: SubscriptionRecord,
    reason: string
  ): Promise<SubscriptionSyncResult>;

  /** 웹훅 / 플랫폼 서버 알림 서명 검증 및 파싱 */
  verifyAndParseWebhook(
    rawBody: string,
    headers: Record<string, string | null>
  ): Promise<WebhookParseResult>;

  /** 구매 복원 및 지급 내역 동기화 */
  restorePurchases(
    userId: string,
    payload?: Record<string, unknown>
  ): Promise<RestoreResult>;
}
