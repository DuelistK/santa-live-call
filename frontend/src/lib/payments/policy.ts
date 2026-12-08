// 플랫폼·국가별 결제 정책 필터 및 프로덕션 Mock 결제 차단 가드
import { ClientPlatform, PaymentProviderId } from "@/types/commerce";
import { PaymentProvider } from "./types";
import { MockPaymentProvider } from "./providers/mockProvider";
import { PGPaymentProvider } from "./providers/pgProvider";
import { AppleIAPPaymentProvider } from "./providers/appleIapProvider";
import { GooglePlayPaymentProvider } from "./providers/googlePlayProvider";

const providerMap: Record<PaymentProviderId, PaymentProvider> = {
  mock: new MockPaymentProvider(),
  pg: new PGPaymentProvider(),
  apple_iap: new AppleIAPPaymentProvider(),
  google_play: new GooglePlayPaymentProvider(),
};

/**
 * 보안 가드: 프로덕션 환경(NODE_ENV === 'production')에서는
 * 어떤 환경변수가 설정되더라도 Mock 결제 및 테스트 임의 지급을 절대 차단합니다.
 */
export function isMockPaymentAllowed(): boolean {
  if (process.env.NODE_ENV === "production") {
    return false;
  }
  if (process.env.DISABLE_MOCK_PAYMENT === "true") {
    return false;
  }
  return true;
}

export function getPaymentProvider(id: PaymentProviderId): PaymentProvider {
  return providerMap[id];
}

/**
 * 출시 플랫폼(web / ios / android) 및 국가 정책에 따라
 * 노출 및 사용 가능한 결제 모듈만 엄격하게 반환합니다.
 * - iOS 네이티브 앱: Apple IAP 정책 준수 (개발/테스트 환경에서만 mock 병행 테스트 가능)
 * - Android 네이티브 앱: Google Play Billing 정책 준수 (개발/테스트 환경에서만 mock 병행 테스트 가능)
 * - Web: PG 결제 모듈 (PG 연동 완료 전에는 미활성 상태 표시, 개발/테스트 환경에서는 mock 활성)
 */
export function getAvailableProvidersForClient(
  platform: ClientPlatform,
  country = "KR"
): Array<{
  id: PaymentProviderId;
  label: string;
  configured: boolean;
  isTestOnly: boolean;
  managementUrl?: string;
}> {
  const allowedIds: PaymentProviderId[] = [];
  const allowMock = isMockPaymentAllowed();

  if (platform === "ios") {
    allowedIds.push("apple_iap");
    if (allowMock) allowedIds.push("mock");
  } else if (platform === "android") {
    allowedIds.push("google_play");
    if (allowMock) allowedIds.push("mock");
  } else {
    // Web (KR 및 글로벌 공통: PG 모듈)
    void country;
    allowedIds.push("pg");
    if (allowMock) allowedIds.push("mock");
  }

  return allowedIds.map((id) => {
    const provider = providerMap[id];
    return {
      id: provider.id,
      label: provider.label,
      configured: provider.isConfigured(),
      isTestOnly: provider.isTestOnly,
      managementUrl: provider.managementUrl,
    };
  });
}

export function assertProviderAllowedForRequest(
  providerId: PaymentProviderId,
  platform: ClientPlatform,
  country = "KR"
): PaymentProvider {
  if (providerId === "mock" && !isMockPaymentAllowed()) {
    throw new Error("MOCK_BLOCKED_IN_PRODUCTION");
  }

  const available = getAvailableProvidersForClient(platform, country);
  const found = available.find((p) => p.id === providerId);
  if (!found) {
    throw new Error(`PROVIDER_NOT_ALLOWED_FOR_PLATFORM:${providerId}:${platform}`);
  }

  const provider = getPaymentProvider(providerId);
  if (!provider.isConfigured()) {
    throw new Error(`PROVIDER_NOT_CONFIGURED:${providerId}`);
  }
  return provider;
}
