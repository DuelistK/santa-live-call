// 산타 통화 설정, 아바타 렌더링 4종 모드, 리포트, 마법 이펙트 및 WebRTC 연결을 위한 공통 타입 정의

export type SantaMagicEffectType = "snow" | "stamp" | "rudolph" | "gift";

export type SantaAvatarMode =
  | "anam"
  | "simli"
  | "loop"
  | "hybrid"
  | "lemonslice"
  | "heygen";

export interface SantaMagicEvent {
  id: string;
  effect: SantaMagicEffectType;
  label: string;
}

export interface PreviousCallMemory {
  callCount: number;
  lastCallDate: string;
  lastGifts: string[];
  lastPromise: string;
  nextCallHook?: string;
  stampsCollected?: number;
}

export interface SecretSantaNote {
  childName: string;
  childAge: string;
  praise: string;
  mission: string;
  giftHint: string;
  nextCallMemo?: string;
  avatarProvider?: SantaAvatarMode;
  previousMemory?: PreviousCallMemory;
}

export interface ChildProfile {
  id: string;
  note: SecretSantaNote;
  habitStamps: string[];
  reports: SantaReportData[];
}

export interface ChatTurn {
  id: string;
  speaker: "santa" | "child";
  text: string;
  timestamp: string;
}

export interface GiftWishDetail {
  name: string;
  priority: number;
  confidence: "high" | "medium" | "low";
  reason?: string;
}

export type MissionPromiseStatus = "committed" | "hesitant" | "not_discussed";

export interface SantaReportData {
  id?: string;
  createdAt?: string;
  childName: string;
  callDurationSec: number;
  detectedGifts: string[];
  giftDetails?: GiftWishDetail[];
  giftReasonSummary?: string;
  childMood?: string;
  childReactionTag?: string;
  promiseStatus?: MissionPromiseStatus;
  conversationSummary: string;
  missionPromise: string;
  santaComment: string;
  highlightQuote?: string;
  nextCallHook?: string;
  aiEnhanced?: boolean;
  transcript: ChatTurn[];
}

export interface ConnectionDetailsResponse {
  serverUrl: string;
  roomName: string;
  participantName: string;
  participantToken: string;
  demoMode: boolean;
  metadata: SecretSantaNote;
  callSessionId?: string;
  remainingSeconds?: number;
}
