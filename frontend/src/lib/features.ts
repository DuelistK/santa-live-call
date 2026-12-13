// 판매·화면 노출 기능 스위치 (코드는 그대로 두고 판매와 화면 노출만 끌 때 사용)
import type { SantaAvatarMode } from "@/types/santa";

/**
 * 정기 구독(월간·연간 자동 갱신) 상품과 구독 관리·해지 안내를 화면에 보일지 여부.
 * false면 스토어 탭·상품·비교표·결제 동의·구독 관리·약관 문구에서 구독 관련 내용을 숨깁니다.
 * 서버도 이 값을 따라 구독 상품 주문을 거절합니다 (createOrder → PRODUCT_NOT_AVAILABLE).
 * 구독 코드와 DB 상품은 그대로 남아 있으므로, 토스 자동결제(빌링) 계약 뒤 다시 열 때는 이 값만 true로 바꾸면 됩니다.
 */
export const SHOW_SUBSCRIPTIONS = false;

/**
 * 기본 산타 영상 아바타 모드 ("loop" | "anam" | "simli" | "hybrid").
 * - "loop": 미리 녹화된 무끊김 멀티모션 영상(31.5초 확장 말하기 + 4종 상태) 사용, 아바타 원가 0원/분 · 동시접속 무제한
 */
export const DEFAULT_AVATAR_PROVIDER: SantaAvatarMode = "loop";

/**
 * 운영 환경(NODE_ENV=production)에서 강제 적용할 아바타 모드.
 * 기존 브라우저 localStorage에 예전 기본값("anam")이 남아 있어도 운영에서는 이 모드로 일관되게 통화합니다.
 * 개발 환경에서는 실험실 시트로 4종(anam/simli/loop/hybrid)을 자유롭게 전환할 수 있습니다.
 */
export const PRODUCTION_AVATAR_PROVIDER: SantaAvatarMode | null = "loop";
