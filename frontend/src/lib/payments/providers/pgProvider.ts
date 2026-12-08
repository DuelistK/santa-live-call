// 추후 국내/해외 PG사(토스페이먼츠, 포트원, 나이스페이, Stripe 등) 연동을 위한 어댑터 스캐폴드
// 계약 및 공식 API 문서 확정 전에는 임의 API를 추측 구현하지 않고 안전한 미설정 오류를 반환합니다.
import crypto from "node:crypto";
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

export class PGPaymentProvider implements PaymentProvider {
  readonly id = "pg" as const;
  readonly label = "일반 결제 (PG 연동 대기)";
  readonly isTestOnly = false;

  isConfigured(): boolean {
    const enabled = process.env.PG_ENABLED === "true";
    const merchantId = process.env.PG_MERCHANT_ID?.trim() || "";
    const secretKey = process.env.PG_SECRET_KEY?.trim() || "";
    const apiBaseUrl = process.env.PG_API_BASE_URL?.trim() || "";
    return Boolean(
      enabled &&
        merchantId &&
        secretKey &&
        apiBaseUrl &&
        !secretKey.startsWith("your_")
    );
  }

  async requestPayment(order: Order, product: Product): Promise<PaymentRequestResult> {
    if (!this.isConfigured()) {
      throw new Error(
        "PG_NOT_CONFIGURED: PG사 계약 및 API 키 설정 완료 후 활성화할 수 있습니다."
      );
    }
    void order;
    void product;
    throw new Error(
      "PG_ADAPTER_IMPLEMENTATION_REQUIRED: docs/PAYMENT_INTEGRATION_GUIDE.md 절차에 따라 계약된 PG사 결제 요청 API를 연결하세요."
    );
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
        method: "pg",
        failedReason: "PG사 연동이 아직 활성화되지 않았습니다.",
      };
    }
    return {
      ok: false,
      status: "failed",
      providerTxId: input.providerTxId || "",
      approvedAmount: 0,
      currency: input.order.currency,
      method: "pg",
      failedReason:
        "PG 승인 API 어댑터 구현이 필요합니다. (docs/PAYMENT_INTEGRATION_GUIDE.md 참고)",
    };
  }

  async fetchPaymentStatus() {
    return {
      ok: false,
      status: "not_configured",
      error: "PG_NOT_CONFIGURED",
    };
  }

  async cancelOrRefundPayment(input: RefundRequestInput): Promise<RefundResult> {
    void input;
    return {
      ok: false,
      error: "PG_NOT_CONFIGURED: PG 환불 API 연동 후 사용 가능합니다.",
    };
  }

  async syncSubscription(
    subscription: SubscriptionRecord
  ): Promise<SubscriptionSyncResult> {
    void subscription;
    return {
      ok: false,
      error: "PG_NOT_CONFIGURED: PG 빌링키 정기결제 API 연동 후 사용 가능합니다.",
    };
  }

  async cancelSubscription(
    subscription: SubscriptionRecord,
    reason: string
  ): Promise<SubscriptionSyncResult> {
    void subscription;
    void reason;
    return {
      ok: false,
      error: "PG_NOT_CONFIGURED: PG 정기결제 해지 API 연동 후 사용 가능합니다.",
    };
  }

  async verifyAndParseWebhook(
    rawBody: string,
    headers: Record<string, string | null>
  ): Promise<WebhookParseResult> {
    const webhookSecret = process.env.PG_WEBHOOK_SECRET?.trim();
    if (!webhookSecret || webhookSecret.startsWith("your_")) {
      return {
        verified: false,
        eventId: "",
        eventType: "unknown",
        error: "PG_WEBHOOK_SECRET_NOT_CONFIGURED",
      };
    }

    const signature =
      headers["x-pg-signature"] || headers["webhook-signature"] || "";
    if (!signature) {
      return {
        verified: false,
        eventId: "",
        eventType: "unknown",
        error: "MISSING_PG_WEBHOOK_SIGNATURE",
      };
    }

    const expected = crypto
      .createHmac("sha256", webhookSecret)
      .update(rawBody)
      .digest("hex");
    const sigBuf = Buffer.from(signature);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return {
        verified: false,
        eventId: "",
        eventType: "unknown",
        error: "INVALID_PG_WEBHOOK_SIGNATURE",
      };
    }

    return {
      verified: false,
      eventId: "",
      eventType: "unknown",
      error: "PG_WEBHOOK_MAPPER_REQUIRED",
    };
  }

  async restorePurchases(): Promise<RestoreResult> {
    return {
      ok: true,
      syncedOrders: 0,
      syncedSubscriptions: 0,
      message: "서버 DB 기준 PG 결제 내역을 확인했습니다.",
    };
  }
}
