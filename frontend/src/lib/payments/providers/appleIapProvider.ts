// Apple App Store 인앱결제 (StoreKit 2 + App Store Server API / Server Notifications v2) 어댑터 스캐폴드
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

export class AppleIAPPaymentProvider implements PaymentProvider {
  readonly id = "apple_iap" as const;
  readonly label = "Apple 인앱결제 (App Store)";
  readonly isTestOnly = false;
  readonly managementUrl = "https://apps.apple.com/account/subscriptions";

  isConfigured(): boolean {
    const enabled = process.env.APPLE_IAP_ENABLED === "true";
    const bundleId = process.env.APPLE_IAP_BUNDLE_ID?.trim() || "";
    const issuerId = process.env.APPLE_IAP_ISSUER_ID?.trim() || "";
    const keyId = process.env.APPLE_IAP_KEY_ID?.trim() || "";
    return Boolean(enabled && bundleId && issuerId && keyId);
  }

  mapProductForProvider(product: Product): Record<string, unknown> {
    const prefix = process.env.APPLE_IAP_PRODUCT_PREFIX || "com.santalivecall";
    return {
      appleProductId: `${prefix}.${product.code.toLowerCase()}`,
    };
  }

  async requestPayment(order: Order, product: Product): Promise<PaymentRequestResult> {
    if (!this.isConfigured()) {
      throw new Error(
        "APPLE_IAP_NOT_CONFIGURED: Apple App Store Connect 상품 심사 및 Server API 키 설정이 필요합니다."
      );
    }
    return {
      provider: "apple_iap",
      providerTxId: `apple_pending_${order.orderNo}`,
      checkoutAction: "native_iap_sheet",
      sdkPayload: {
        orderId: order.id,
        appAccountToken: order.userId,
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
        method: "apple_iap",
        failedReason: "Apple IAP 서버 검증 키가 아직 설정되지 않았습니다.",
      };
    }
    if (!input.appleSignedTransaction) {
      return {
        ok: false,
        status: "failed",
        providerTxId: "",
        approvedAmount: 0,
        currency: input.order.currency,
        method: "apple_iap",
        failedReason: "StoreKit 2 signedTransactionInfo(JWS)가 누락되었습니다.",
      };
    }
    // 실제 출시 시 @apple/app-store-server-library SignedDataVerifier로 JWS 체인 검증 수행
    return {
      ok: false,
      status: "failed",
      providerTxId: "",
      approvedAmount: 0,
      currency: input.order.currency,
      method: "apple_iap",
      failedReason:
        "Apple JWS 검증 어댑터 연결 필요 (docs/PAYMENT_INTEGRATION_GUIDE.md 참고)",
    };
  }

  async fetchPaymentStatus() {
    return { ok: false, status: "not_configured", error: "APPLE_IAP_NOT_CONFIGURED" };
  }

  async cancelOrRefundPayment(input: RefundRequestInput): Promise<RefundResult> {
    void input;
    // Apple IAP 환불은 Apple 정책상 App Store 환불 요청 / Server Notification(REFUND)으로만 처리됨
    return {
      ok: false,
      error:
        "Apple 인앱결제 환불은 Apple 지원(reportaproblem.apple.com)을 통해 처리되며 Server Notification v2 수신 시 자동 회수됩니다.",
    };
  }

  async syncSubscription(
    subscription: SubscriptionRecord
  ): Promise<SubscriptionSyncResult> {
    void subscription;
    return {
      ok: false,
      managementUrl: this.managementUrl,
      error: "APPLE_IAP_NOT_CONFIGURED",
    };
  }

  async cancelSubscription(
    subscription: SubscriptionRecord,
    reason: string
  ): Promise<SubscriptionSyncResult> {
    void subscription;
    void reason;
    // Apple 정책상 앱 내 직접 해지 대신 iOS 구독 관리 화면으로 안내
    return {
      ok: true,
      managementUrl: this.managementUrl,
      error: "Apple 구독 해지는 iOS 기기 설정 > Apple ID > 구독 관리에서 진행합니다.",
    };
  }

  async verifyAndParseWebhook(): Promise<WebhookParseResult> {
    return {
      verified: false,
      eventId: "",
      eventType: "unknown",
      error: "APPLE_SERVER_NOTIFICATIONS_V2_NOT_CONFIGURED",
    };
  }

  async restorePurchases(): Promise<RestoreResult> {
    return {
      ok: true,
      syncedOrders: 0,
      syncedSubscriptions: 0,
      message: "Apple StoreKit 2 복원 트랜잭션 검증 대기 상태입니다.",
    };
  }
}
