// 개발 및 테스트 환경 전용 MockPaymentProvider (프로덕션에서는 policy.ts에서 원천 차단)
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

export class MockPaymentProvider implements PaymentProvider {
  readonly id = "mock" as const;
  readonly label = "테스트 결제 (개발/검증 전용)";
  readonly isTestOnly = true;

  isConfigured(): boolean {
    return process.env.NODE_ENV !== "production" && process.env.DISABLE_MOCK_PAYMENT !== "true";
  }

  async requestPayment(order: Order, product: Product): Promise<PaymentRequestResult> {
    if (!this.isConfigured()) {
      throw new Error("MOCK_BLOCKED_IN_PRODUCTION");
    }
    const providerTxId = `mock_tx_${crypto.randomBytes(6).toString("hex")}`;
    return {
      provider: "mock",
      providerTxId,
      checkoutAction: "mock_simulator",
      sdkPayload: {
        orderId: order.id,
        orderNo: order.orderNo,
        amount: order.amount,
        currency: order.currency,
        productName: product.name,
        isTest: true,
      },
    };
  }

  async verifyAndApprovePayment(
    input: PaymentVerificationInput
  ): Promise<PaymentVerificationResult> {
    if (!this.isConfigured()) {
      throw new Error("MOCK_BLOCKED_IN_PRODUCTION");
    }

    const txId =
      input.providerTxId || `mock_tx_${crypto.randomBytes(6).toString("hex")}`;
    const outcome = input.mockOutcome || "success";

    if (outcome === "fail") {
      return {
        ok: false,
        status: "failed",
        providerTxId: txId,
        approvedAmount: 0,
        currency: input.order.currency,
        method: input.method || "mock_card",
        failedReason: "테스트 결제 실패 시나리오 (한도 초과/승인 거절 모의)",
        safeMetadata: { simulatedOutcome: "fail" },
      };
    }

    if (outcome === "cancel") {
      return {
        ok: false,
        status: "cancelled",
        providerTxId: txId,
        approvedAmount: 0,
        currency: input.order.currency,
        method: input.method || "mock_card",
        failedReason: "사용자가 결제를 취소했습니다.",
        safeMetadata: { simulatedOutcome: "cancel" },
      };
    }

    if (outcome === "network_disconnect") {
      return {
        ok: false,
        status: "pending",
        providerTxId: txId,
        approvedAmount: 0,
        currency: input.order.currency,
        method: input.method || "mock_card",
        failedReason:
          "결제 승인 응답 중 네트워크 단절이 발생했습니다. 결제 상태를 다시 동기화해 주세요.",
        safeMetadata: { simulatedOutcome: "network_disconnect" },
      };
    }

    // 서버 측 금액 일치 검증 (클라이언트가 금액을 변조해도 DB 주문 금액과 불일치하면 거절)
    if (
      typeof input.reportedAmount === "number" &&
      input.reportedAmount !== input.order.amount
    ) {
      return {
        ok: false,
        status: "failed",
        providerTxId: txId,
        approvedAmount: 0,
        currency: input.order.currency,
        method: input.method || "mock_card",
        failedReason: "서버 주문 금액과 결제 승인 금액이 일치하지 않습니다.",
        safeMetadata: { mismatchDetected: true },
      };
    }

    return {
      ok: true,
      status: "approved",
      providerTxId: txId,
      approvedAmount: input.order.amount,
      currency: input.order.currency,
      method: input.method || "mock_easy_pay",
      providerSubId:
        input.product.productType === "subscription"
          ? `mock_sub_${crypto.randomBytes(6).toString("hex")}`
          : undefined,
      safeMetadata: {
        simulatedOutcome: "success",
        verifiedByServer: true,
      },
    };
  }

  async fetchPaymentStatus(providerTxId: string) {
    if (!this.isConfigured()) {
      return { ok: false, status: "blocked", error: "MOCK_BLOCKED_IN_PRODUCTION" };
    }
    return { ok: true, status: providerTxId.startsWith("mock_tx_") ? "approved" : "unknown" };
  }

  async cancelOrRefundPayment(input: RefundRequestInput): Promise<RefundResult> {
    if (!this.isConfigured()) {
      return { ok: false, error: "MOCK_BLOCKED_IN_PRODUCTION" };
    }
    return {
      ok: true,
      providerRefundId: `mock_rf_${crypto.randomBytes(6).toString("hex")}`,
    };
  }

  async syncSubscription(
    subscription: SubscriptionRecord
  ): Promise<SubscriptionSyncResult> {
    if (!this.isConfigured()) {
      return { ok: false, error: "MOCK_BLOCKED_IN_PRODUCTION" };
    }
    return {
      ok: true,
      status: subscription.status,
      autoRenew: subscription.autoRenew,
      nextBillingAt: subscription.nextBillingAt,
      currentPeriodEnd: subscription.currentPeriodEnd,
    };
  }

  async cancelSubscription(
    subscription: SubscriptionRecord,
    reason: string
  ): Promise<SubscriptionSyncResult> {
    if (!this.isConfigured()) {
      return { ok: false, error: "MOCK_BLOCKED_IN_PRODUCTION" };
    }
    void reason;
    return {
      ok: true,
      status: "cancel_at_period_end",
      autoRenew: false,
      nextBillingAt: null,
      currentPeriodEnd: subscription.currentPeriodEnd,
    };
  }

  async verifyAndParseWebhook(
    rawBody: string,
    headers: Record<string, string | null>
  ): Promise<WebhookParseResult> {
    if (!this.isConfigured()) {
      return {
        verified: false,
        eventId: "",
        eventType: "unknown",
        error: "MOCK_BLOCKED_IN_PRODUCTION",
      };
    }

    const expectedSecret = process.env.MOCK_WEBHOOK_SECRET || "santa-mock-webhook-dev";
    const providedSig = headers["x-mock-signature"];
    if (providedSig) {
      const expectedSig = crypto
        .createHmac("sha256", expectedSecret)
        .update(rawBody)
        .digest("hex");
      if (providedSig !== expectedSig) {
        return {
          verified: false,
          eventId: "",
          eventType: "unknown",
          error: "INVALID_MOCK_WEBHOOK_SIGNATURE",
        };
      }
    }

    const parsed = JSON.parse(rawBody) as {
      eventId?: string;
      eventType?: WebhookParseResult["eventType"];
      orderId?: string;
      providerTxId?: string;
      providerSubId?: string;
      amount?: number;
      cancelledAmount?: number;
      reason?: string;
    };

    return {
      verified: true,
      eventId: parsed.eventId || `mock_evt_${crypto.randomBytes(6).toString("hex")}`,
      eventType: parsed.eventType || "unknown",
      orderId: parsed.orderId,
      providerTxId: parsed.providerTxId,
      providerSubId: parsed.providerSubId,
      amount: parsed.amount,
      cancelledAmount: parsed.cancelledAmount,
      reason: parsed.reason,
    };
  }

  async restorePurchases(): Promise<RestoreResult> {
    if (!this.isConfigured()) {
      return {
        ok: false,
        syncedOrders: 0,
        syncedSubscriptions: 0,
        message: "프로덕션 환경에서는 테스트 복원을 사용할 수 없습니다.",
      };
    }
    return {
      ok: true,
      syncedOrders: 0,
      syncedSubscriptions: 0,
      message: "테스트 결제 내역 및 이용권 잔액 동기화를 완료했습니다.",
    };
  }
}
