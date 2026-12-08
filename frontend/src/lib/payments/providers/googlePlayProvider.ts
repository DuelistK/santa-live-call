// Google Play Billing (Play Developer API + Real-time Developer Notifications) 어댑터 스캐폴드
import { Order, Product, SubscriptionRecord } from "@/types/commerce";
import {
  PaymentProvider,
  PaymentRequestResult,
  PaymentVerificationInput,
  PaymentVerificationResult,
  RefundRequestInput,
  RefundResult,
  RestoreResult,
  SubscriptionSyncResult,
  WebhookParseResult,
} from "../types";

export class GooglePlayPaymentProvider implements PaymentProvider {
  readonly id = "google_play" as const;
  readonly label = "Google Play 인앱결제";
  readonly isTestOnly = false;
  readonly managementUrl = "https://play.google.com/store/account/subscriptions";

  isConfigured(): boolean {
    const enabled = process.env.GOOGLE_PLAY_BILLING_ENABLED === "true";
    const packageName = process.env.GOOGLE_PLAY_PACKAGE_NAME?.trim() || "";
    const serviceAccount = process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON?.trim() || "";
    return Boolean(enabled && packageName && serviceAccount);
  }

  mapProductForProvider(product: Product): Record<string, unknown> {
    return {
      googleProductId: product.code.toLowerCase(),
      packageName: process.env.GOOGLE_PLAY_PACKAGE_NAME || "com.santalivecall.app",
    };
  }

  async requestPayment(order: Order, product: Product): Promise<PaymentRequestResult> {
    if (!this.isConfigured()) {
      throw new Error(
        "GOOGLE_PLAY_NOT_CONFIGURED: Google Play Console 상품 등록 및 서비스 계정 설정이 필요합니다."
      );
    }
    return {
      provider: "google_play",
      providerTxId: `gplay_pending_${order.orderNo}`,
      checkoutAction: "native_iap_sheet",
      sdkPayload: {
        orderId: order.id,
        obfuscatedAccountId: order.userId,
        ...this.mapProductForProvider(product),
      },
    };
  }

  async verifyAndApprovePayment(
    input: PaymentVerificationInput
  ): Promise<PaymentVerificationResult> {
    if (!this.isConfigured()) {
      return {
        ok: false,
        status: "failed",
        providerTxId: input.providerTxId || "",
        approvedAmount: 0,
        currency: input.order.currency,
        method: "google_play",
        failedReason: "Google Play Billing 서버 검증 설정이 아직 완료되지 않았습니다.",
      };
    }
    if (!input.googlePurchaseToken) {
      return {
        ok: false,
        status: "failed",
        providerTxId: "",
        approvedAmount: 0,
        currency: input.order.currency,
        method: "google_play",
        failedReason: "Google Play purchaseToken이 누락되었습니다.",
      };
    }
    return {
      ok: false,
      status: "failed",
      providerTxId: "",
      approvedAmount: 0,
      currency: input.order.currency,
      method: "google_play",
      failedReason:
        "Google Play Developer API 영수증 검증 어댑터 연결 필요 (docs/PAYMENT_INTEGRATION_GUIDE.md 참고)",
    };
  }

  async fetchPaymentStatus() {
    return { ok: false, status: "not_configured", error: "GOOGLE_PLAY_NOT_CONFIGURED" };
  }

  async cancelOrRefundPayment(input: RefundRequestInput): Promise<RefundResult> {
    void input;
    return {
      ok: false,
      error: "GOOGLE_PLAY_NOT_CONFIGURED: Google Play Voided Purchases / Refund API 연동 후 사용 가능합니다.",
    };
  }

  async syncSubscription(
    subscription: SubscriptionRecord
  ): Promise<SubscriptionSyncResult> {
    void subscription;
    return {
      ok: false,
      managementUrl: this.managementUrl,
      error: "GOOGLE_PLAY_NOT_CONFIGURED",
    };
  }

  async cancelSubscription(
    subscription: SubscriptionRecord,
    reason: string
  ): Promise<SubscriptionSyncResult> {
    void subscription;
    void reason;
    return {
      ok: true,
      managementUrl: this.managementUrl,
      error: "Google Play 구독 해지는 Play 스토어 > 결제 및 정기 결제에서 관리할 수 있습니다.",
    };
  }

  async verifyAndParseWebhook(): Promise<WebhookParseResult> {
    return {
      verified: false,
      eventId: "",
      eventType: "unknown",
      error: "GOOGLE_PLAY_RTDN_NOT_CONFIGURED",
    };
  }

  async restorePurchases(): Promise<RestoreResult> {
    return {
      ok: true,
      syncedOrders: 0,
      syncedSubscriptions: 0,
      message: "Google Play Billing 복원 트랜잭션 검증 대기 상태입니다.",
    };
  }
}
