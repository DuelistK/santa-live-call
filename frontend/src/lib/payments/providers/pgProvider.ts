// 토스페이먼츠 결제창형(gck/gsk 키) 웹 결제 어댑터: 승인·조회·취소 API 호출과 웹훅 재조회 검증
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

const DEFAULT_TOSS_API_BASE_URL = "https://api.tosspayments.com";

/** 토스 결제 조회·승인·취소 응답 중 우리가 쓰는 필드 */
interface TossPayment {
  paymentKey: string;
  orderId: string;
  status: string;
  method?: string | null;
  totalAmount: number;
  balanceAmount?: number;
  currency?: string;
  approvedAt?: string | null;
  type?: string;
  cancels?: Array<{ transactionKey?: string }> | null;
}

type TossResult =
  | { ok: true; payment: TossPayment }
  | { ok: false; code: string; message: string; networkError?: boolean };

function readEnv(name: string): string {
  const value = process.env[name]?.trim() || "";
  return value.startsWith("your_") ? "" : value;
}

export class PGPaymentProvider implements PaymentProvider {
  readonly id = "pg" as const;

  get label(): string {
    return this.isTestOnly
      ? "신용·체크카드 · 간편결제 (테스트 키 · 실제 과금 없음)"
      : "신용·체크카드 · 간편결제";
  }

  /** 테스트 키로 받은 결제는 실제 돈이 오가지 않으므로 테스트 주문으로 기록 */
  get isTestOnly(): boolean {
    return readEnv("PG_SECRET_KEY").startsWith("test_");
  }

  /** 주문서형 결제위젯 초기화용 공개 클라이언트 키 (미설정이면 null) */
  getClientKey(): string | null {
    return this.isConfigured() ? readEnv("PG_CLIENT_KEY") : null;
  }

  /** 토스 규칙(22자 이상, 추측하기 어려운 값)에 맞춘 회원 식별값 */
  buildCustomerKey(userId: string): string {
    return crypto.createHash("sha256").update(`toss-customer:${userId}`).digest("hex");
  }

  isConfigured(): boolean {
    if (process.env.PG_ENABLED !== "true") return false;
    const clientKey = readEnv("PG_CLIENT_KEY");
    const secretKey = readEnv("PG_SECRET_KEY");
    // 결제창형은 gck/gsk 세트만 쓰며, 테스트·라이브를 섞으면 토스가 INVALID_API_KEY로 거절
    const mode = secretKey.startsWith("test_gsk") ? "test" : secretKey.startsWith("live_gsk") ? "live" : "";
    // 라이브 키는 실결제 활성화 스위치(PG_LIVE_ENABLED=true)를 따로 켜야만 쓴다.
    // 키만 바꿔 넣는 실수로 실제 결제가 열리지 않게 하기 위함
    if (mode === "live" && process.env.PG_LIVE_ENABLED !== "true") return false;
    return Boolean(mode && clientKey.startsWith(`${mode}_gck`));
  }

  /**
   * paymentKey로 토스 결제를 조회한다. 승인 응답을 못 받았거나 DB 기록이 빠진 주문을 맞출 때 쓴다.
   * (주문번호 조회 API는 결제창형 gsk 키로 부를 수 없어 paymentKey로만 조회)
   */
  async fetchPaymentByKey(paymentKey: string): Promise<TossResult> {
    if (!this.isConfigured()) {
      return { ok: false, code: "PG_NOT_CONFIGURED", message: "토스페이먼츠 연동이 활성화되지 않았습니다." };
    }
    return this.callToss("GET", `/v1/payments/${encodeURIComponent(paymentKey)}`);
  }

  private async callToss(
    method: "GET" | "POST",
    path: string,
    body?: Record<string, unknown>,
    idempotencyKey?: string
  ): Promise<TossResult> {
    const baseUrl = readEnv("PG_API_BASE_URL") || DEFAULT_TOSS_API_BASE_URL;
    const auth = Buffer.from(`${readEnv("PG_SECRET_KEY")}:`).toString("base64");
    const headers: Record<string, string> = {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/json",
    };
    if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;

    let res: Response;
    try {
      res = await fetch(`${baseUrl}${path}`, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(30_000),
      });
    } catch (err) {
      return {
        ok: false,
        code: "NETWORK_ERROR",
        message: err instanceof Error ? err.message : "토스페이먼츠 서버에 연결하지 못했습니다.",
        networkError: true,
      };
    }

    const json = (await res.json().catch(() => null)) as
      | (TossPayment & { code?: string; message?: string })
      | null;
    if (!res.ok || !json) {
      return {
        ok: false,
        code: json?.code || `HTTP_${res.status}`,
        message: json?.message || "토스페이먼츠 요청이 실패했습니다.",
      };
    }
    return { ok: true, payment: json };
  }

  async requestPayment(order: Order, product: Product): Promise<PaymentRequestResult> {
    if (!this.isConfigured()) {
      throw new Error("PG_NOT_CONFIGURED: 토스페이먼츠 키(PG_CLIENT_KEY, PG_SECRET_KEY) 설정 후 사용할 수 있습니다.");
    }
    if (product.productType === "subscription") {
      // 정기 구독은 토스 자동결제(빌링) 계약이 따로 필요해 아직 지원하지 않음
      throw new Error("PROVIDER_SUBSCRIPTION_NOT_SUPPORTED:pg");
    }
    if (order.currency !== "KRW") {
      throw new Error("PROVIDER_CURRENCY_NOT_SUPPORTED:pg");
    }

    return {
      provider: "pg",
      providerTxId: "",
      checkoutAction: "client_sdk",
      sdkPayload: {
        clientKey: readEnv("PG_CLIENT_KEY"),
        customerKey: this.buildCustomerKey(order.userId),
        orderId: order.id,
        orderName: product.name.slice(0, 100),
        amount: order.amount,
        currency: order.currency,
      },
    };
  }

  async verifyAndApprovePayment(
    input: PaymentVerificationInput
  ): Promise<PaymentVerificationResult> {
    const paymentKey = input.pgPaymentKey || "";
    const fail = (
      status: PaymentVerificationResult["status"],
      failedReason: string,
      safeMetadata?: Record<string, unknown>
    ): PaymentVerificationResult => ({
      ok: false,
      status,
      providerTxId: paymentKey,
      approvedAmount: 0,
      currency: input.order.currency,
      method: "toss",
      failedReason,
      safeMetadata,
    });

    if (!this.isConfigured()) {
      return fail("failed", "토스페이먼츠 연동이 아직 활성화되지 않았습니다.");
    }
    if (!paymentKey) {
      return fail("failed", "결제 키(paymentKey)가 없습니다.");
    }
    // 성공 URL에 붙어 온 금액이 서버 주문 금액과 다르면 승인 API를 부르지 않는다
    if (input.reportedAmount !== input.order.amount) {
      return fail("failed", "서버 주문 금액과 결제 요청 금액이 일치하지 않습니다.", {
        mismatchDetected: true,
      });
    }

    const result = await this.callToss(
      "POST",
      "/v1/payments/confirm",
      { paymentKey, orderId: input.order.id, amount: input.order.amount },
      `confirm_${paymentKey}`
    );

    if (!result.ok) {
      // 응답을 못 받은 경우 토스에서는 승인됐을 수 있으므로 보류로 두고 웹훅·재조회로 맞춘다
      return fail(
        result.networkError ? "pending" : "failed",
        result.networkError
          ? "결제 승인 응답을 받지 못했습니다. 잠시 뒤 구매 내역에서 결제 상태를 확인해 주세요."
          : result.message,
        { tossCode: result.code }
      );
    }

    const payment = result.payment;
    if (payment.status !== "DONE") {
      return fail("failed", `결제가 완료되지 않았습니다. (${payment.status})`, {
        tossStatus: payment.status,
      });
    }
    if (payment.orderId !== input.order.id) {
      return fail("failed", "토스 결제의 주문번호가 서버 주문과 다릅니다.", { mismatchDetected: true });
    }

    return {
      ok: true,
      status: "approved",
      providerTxId: payment.paymentKey,
      approvedAmount: payment.totalAmount,
      currency: payment.currency || input.order.currency,
      method: payment.method || "toss",
      safeMetadata: {
        tossStatus: payment.status,
        tossType: payment.type,
        approvedAt: payment.approvedAt,
      },
    };
  }

  async fetchPaymentStatus(providerTxId: string) {
    if (!this.isConfigured()) {
      return { ok: false, status: "not_configured", error: "PG_NOT_CONFIGURED" };
    }
    const result = await this.callToss("GET", `/v1/payments/${encodeURIComponent(providerTxId)}`);
    if (!result.ok) {
      return { ok: false, status: "unknown", error: result.code };
    }
    return { ok: true, status: result.payment.status };
  }

  async cancelOrRefundPayment(input: RefundRequestInput): Promise<RefundResult> {
    if (!this.isConfigured()) {
      return { ok: false, error: "PG_NOT_CONFIGURED" };
    }
    if (!input.providerTxId) {
      return { ok: false, error: "PG_PAYMENT_KEY_MISSING: 환불할 결제 키가 없습니다." };
    }

    const result = await this.callToss(
      "POST",
      `/v1/payments/${encodeURIComponent(input.providerTxId)}/cancel`,
      { cancelReason: input.reason.slice(0, 200), cancelAmount: input.amount },
      // 같은 환불을 다시 요청해도(응답 유실·재시도) 토스가 두 번 취소하지 않도록
      input.idempotencyKey
    );
    if (!result.ok) {
      return { ok: false, error: `PG_REFUND_REJECTED:${result.code}:${result.message}` };
    }
    const cancels = result.payment.cancels || [];
    return {
      ok: true,
      providerRefundId: cancels[cancels.length - 1]?.transactionKey || input.providerTxId,
    };
  }

  async syncSubscription(
    subscription: SubscriptionRecord
  ): Promise<SubscriptionSyncResult> {
    void subscription;
    return {
      ok: false,
      error: "PG_NOT_CONFIGURED: 토스 자동결제(빌링) 연동 후 사용 가능합니다.",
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
      error: "PG_NOT_CONFIGURED: 토스 자동결제(빌링) 연동 후 사용 가능합니다.",
    };
  }

  /**
   * 웹훅 본문은 누구나 보낼 수 있으므로 그대로 믿지 않는다.
   * 본문의 paymentKey로 결제 조회 API를 다시 불러, 그 결과(주문번호·금액·상태)만 사용한다.
   */
  async verifyAndParseWebhook(
    rawBody: string,
    headers: Record<string, string | null>
  ): Promise<WebhookParseResult> {
    void headers;
    if (!this.isConfigured()) {
      return { verified: false, eventId: "", eventType: "unknown", error: "PG_NOT_CONFIGURED" };
    }

    let body: { eventType?: string; data?: { paymentKey?: string } };
    try {
      body = JSON.parse(rawBody);
    } catch {
      return { verified: false, eventId: "", eventType: "unknown", error: "INVALID_WEBHOOK_BODY" };
    }

    const paymentKey = body.data?.paymentKey;
    if (body.eventType !== "PAYMENT_STATUS_CHANGED" || !paymentKey) {
      // 쓰지 않는 이벤트도 200으로 받아야 토스가 재전송을 멈춘다
      return {
        verified: true,
        eventId: `toss:ignored:${crypto.createHash("sha256").update(rawBody).digest("hex")}`,
        eventType: "unknown",
      };
    }

    const result = await this.callToss("GET", `/v1/payments/${encodeURIComponent(paymentKey)}`);
    if (!result.ok) {
      return {
        verified: false,
        eventId: "",
        eventType: "unknown",
        error: `WEBHOOK_VERIFICATION_FAILED:${result.code}`,
      };
    }

    const payment = result.payment;
    const eventType: WebhookParseResult["eventType"] =
      payment.status === "DONE"
        ? "payment.approved"
        : payment.status === "CANCELED" || payment.status === "PARTIAL_CANCELED"
        ? "payment.cancelled"
        : payment.status === "ABORTED" || payment.status === "EXPIRED"
        ? "payment.failed"
        : "unknown";

    return {
      verified: true,
      // 부분 취소가 여러 번 일어나도 각각 처리되도록 남은 금액까지 넣는다
      eventId: `toss:${payment.paymentKey}:${payment.status}:${payment.balanceAmount ?? ""}`,
      eventType,
      orderId: payment.orderId,
      providerTxId: payment.paymentKey,
      amount: payment.totalAmount,
      cancelledAmount:
        typeof payment.balanceAmount === "number"
          ? Math.max(0, payment.totalAmount - payment.balanceAmount)
          : undefined,
      method: payment.method || "toss",
    };
  }

  async restorePurchases(): Promise<RestoreResult> {
    return {
      ok: true,
      syncedOrders: 0,
      syncedSubscriptions: 0,
      message: "서버 DB 기준 결제 내역을 확인했습니다.",
    };
  }
}
