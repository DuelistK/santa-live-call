// PG / Apple App Store / Google Play / Mock 웹훅 수신 및 멱등 처리 엔드포인트
import { NextRequest, NextResponse } from "next/server";
import { processPaymentWebhook } from "@/lib/payments/service";
import { PaymentProviderId } from "@/types/commerce";

const VALID_PROVIDERS = new Set<PaymentProviderId>([
  "mock",
  "pg",
  "apple_iap",
  "google_play",
]);

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ provider: string }> }
) {
  try {
    const { provider } = await context.params;
    if (!VALID_PROVIDERS.has(provider as PaymentProviderId)) {
      return NextResponse.json({ error: "UNKNOWN_PROVIDER" }, { status: 400 });
    }

    const rawBody = await req.text();
    const headers: Record<string, string | null> = {
      "x-pg-signature": req.headers.get("x-pg-signature"),
      "webhook-signature": req.headers.get("webhook-signature"),
      "x-mock-signature": req.headers.get("x-mock-signature"),
      authorization: req.headers.get("authorization"),
    };

    const result = await processPaymentWebhook(
      provider as PaymentProviderId,
      rawBody,
      headers
    );
    return NextResponse.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "WEBHOOK_ERROR";
    const status = msg.startsWith("MOCK_BLOCKED")
      ? 403
      : msg.includes("SIGNATURE") || msg.includes("VERIFICATION")
      ? 401
      : 400;
    return NextResponse.json({ error: msg }, { status });
  }
}
