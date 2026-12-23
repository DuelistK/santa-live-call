"use client";
// 산타 발신 연결 연출, 실시간 음성·아바타 통화 및 백그라운드 하이라이트 영상 녹화 화면

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  LiveKitRoom,
  RoomAudioRenderer,
  useDataChannel,
  useLocalParticipant,
  useRoomContext,
  useTracks,
} from "@livekit/components-react";
import { RoomEvent, Track } from "livekit-client";
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  PhoneOff,
  Volume2,
  VolumeX,
  MessageSquare,
  Send,
  AlertCircle,
  RefreshCw,
  Clock,
  Lock,
  WifiOff,
} from "lucide-react";
import { isAfterChristmas } from "@/lib/season";
import { useSantaSession } from "@/context/SantaSessionContext";
import { ParentGateModal } from "@/components/ParentGateModal";
import { ChatTurn, ConnectionDetailsResponse } from "@/types/santa";
import { DEFAULT_AVATAR_PROVIDER, PRODUCTION_AVATAR_PROVIDER } from "@/lib/features";
import { pickMatchedListeningCue, pickMatchedTalkingCue } from "@/lib/santaMotionPoseMap";

// Web Audio API 기반 통화 연결음(듀얼 톤 신호음) 생성 훅
function useOutgoingDialTone(active: boolean, muted: boolean) {
  useEffect(() => {
    if (!active || muted || typeof window === "undefined") return;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    let ctx: AudioContext | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;

    const playRingback = () => {
      try {
        if (!ctx) ctx = new AudioCtx();
        if (ctx.state === "suspended") ctx.resume();

        const now = ctx.currentTime;
        const osc1 = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        const gain = ctx.createGain();

        osc1.type = "sine";
        osc2.type = "sine";
        osc1.frequency.setValueAtTime(440, now);
        osc2.frequency.setValueAtTime(480, now);

        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(0.035, now + 0.05);
        gain.gain.setValueAtTime(0.035, now + 0.75);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.85);

        osc1.connect(gain);
        osc2.connect(gain);
        gain.connect(ctx.destination);

        osc1.start(now);
        osc2.start(now);
        osc1.stop(now + 0.88);
        osc2.stop(now + 0.88);
      } catch {
        // 브라우저 자동재생 정책 차단 시 무시
      }
    };

    playRingback();
    timer = setInterval(playRingback, 2200);

    return () => {
      if (timer) clearInterval(timer);
      if (ctx) {
        ctx.close().catch(() => {});
      }
    };
  }, [active, muted]);
}

// 산타에게서 걸려온 전화의 벨소리(캐럴 루프) + 진동. muted면 진동만 유지
// 예약 수신 전화는 최대 12시간 뒤까지만 받는다 (오래된 링크로 들어오면 바로 거는 화면으로)
const MAX_INCOMING_WAIT_MS = 12 * 60 * 60 * 1000;

// 남은 시간을 '1시간 5분', '3분 20초'처럼 보여 준다
function formatWaitRemain(totalSec: number): string {
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const sec = totalSec % 60;
  if (h > 0) return m > 0 ? `${h}시간 ${m}분` : `${h}시간`;
  if (m > 0) return sec > 0 ? `${m}분 ${sec}초` : `${m}분`;
  return `${sec}초`;
}

function useIncomingRingtone(active: boolean, muted: boolean) {
  useEffect(() => {
    if (!active || typeof window === "undefined") return;

    let audio: HTMLAudioElement | null = null;
    if (!muted) {
      audio = new window.Audio("/audio/christmas-carol-bgm.mp3");
      audio.loop = true;
      audio.volume = 0.6;
      audio.play().catch(() => {});
    }

    // 브라우저는 사용자가 한 번이라도 탭한 뒤에만 진동을 허용 (그 전 호출은 콘솔 오류만 남김)
    const canVibrate =
      typeof navigator.vibrate === "function" &&
      (navigator.userActivation?.hasBeenActive ?? true);
    const vibrate = () => {
      if (canVibrate) navigator.vibrate([700, 400, 700]);
    };
    vibrate();
    const timer = setInterval(vibrate, 3000);

    return () => {
      clearInterval(timer);
      if (canVibrate) navigator.vibrate(0);
      audio?.pause();
    };
  }, [active, muted]);
}

// 우측 상단 전면 카메라 PIP (LiveKit 로컬 카메라 트랙 우선 재사용으로 중복 getUserMedia 및 깜빡임 원천 방지)
const ChildFrontCameraPip = React.memo(function ChildFrontCameraPip({
  videoEnabled,
  childName,
  videoRef,
  externalVideoTrack,
  onPermissionDenied,
}: {
  videoEnabled: boolean;
  childName: string;
  videoRef: React.MutableRefObject<HTMLVideoElement | null>;
  externalVideoTrack?: MediaStreamTrack | null;
  onPermissionDenied: () => void;
}) {
  const [hasCamera, setHasCamera] = useState(false);
  const onDeniedRef = useRef(onPermissionDenied);

  useEffect(() => {
    onDeniedRef.current = onPermissionDenied;
  }, [onPermissionDenied]);

  useEffect(() => {
    let activeStream: MediaStream | null = null;
    let cancelled = false;

    if (!videoEnabled) {
      setHasCamera(false);
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
      return;
    }

    // LiveKit이 발행 중인 전면 카메라 트랙이 있으면 중복 getUserMedia 없이 그대로 렌더링
    if (externalVideoTrack && externalVideoTrack.readyState === "live") {
      if (videoRef.current) {
        videoRef.current.srcObject = new MediaStream([externalVideoTrack]);
        videoRef.current.play().catch(() => {});
      }
      setHasCamera(true);
      return;
    }

    navigator.mediaDevices
      ?.getUserMedia({
        video: { facingMode: "user", width: { ideal: 320 }, height: { ideal: 420 } },
        audio: false,
      })
      .then((mediaStream) => {
        if (cancelled) {
          mediaStream.getTracks().forEach((t) => t.stop());
          return;
        }
        activeStream = mediaStream;
        if (videoRef.current) {
          videoRef.current.srcObject = mediaStream;
          videoRef.current.play().catch(() => {});
        }
        setHasCamera(true);
      })
      .catch(() => {
        if (!cancelled) {
          setHasCamera(false);
          onDeniedRef.current();
        }
      });

    return () => {
      cancelled = true;
      activeStream?.getTracks().forEach((t) => t.stop());
    };
  }, [videoEnabled, externalVideoTrack, videoRef]);

  if (!videoEnabled) return null;

  return (
    <div className="relative w-24 h-32 rounded-2xl overflow-hidden border border-white/20 shadow-2xl bg-[#111827] shrink-0">
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className={`w-full h-full object-cover scale-x-[-1] transition-opacity duration-300 ${
          hasCamera ? "opacity-100" : "opacity-0"
        }`}
      />
      {!hasCamera && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#111827] p-2 text-center">
          <span className="text-[11px] text-[#F9F6F0]/60 font-medium">카메라 준비 중</span>
        </div>
      )}
      <div className="absolute bottom-1.5 left-1.5 right-1.5 flex items-center justify-between px-2 py-0.5 rounded-md bg-black/60 backdrop-blur-sm">
        <span className="text-[10px] font-medium text-[#F9F6F0] truncate">
          {childName || "나"}
        </span>
        <span
          className={`w-1.5 h-1.5 rounded-full ${
            hasCamera ? "bg-emerald-400" : "bg-white/40"
          }`}
        />
      </div>
    </div>
  );
});

// LiveKit Room 내부 실시간 아바타 비디오/오디오 트랙 & DataChannel 수신 컴포넌트
function LiveKitActiveStage({
  onAvatarReady,
  onRemoteReport,
  onRemoteTranscript,
  onRemoteEndCall,
  onProvideChatSender,
  onLocalMicTrack,
  onLocalCamTrack,
  onRemoteAudioTracks,
  onAudioPlaybackBlocked,
  onProvideAudioUnlocker,
  onConnectionStateChange,
  micEnabled,
  camEnabled,
}: {
  onAvatarReady: (hasVideo: boolean) => void;
  onRemoteReport: (payload: Record<string, unknown>) => void;
  onRemoteTranscript: (speaker: "santa" | "child", text: string, isFinal?: boolean) => void;
  onRemoteEndCall: (agentReason: string) => void;
  onProvideChatSender: (sender: ((text: string) => void) | null) => void;
  onLocalMicTrack: (track: MediaStreamTrack | null) => void;
  onLocalCamTrack: (track: MediaStreamTrack | null) => void;
  onRemoteAudioTracks: (tracks: MediaStreamTrack[]) => void;
  onAudioPlaybackBlocked: (blocked: boolean) => void;
  onProvideAudioUnlocker: (unlocker: (() => void) | null) => void;
  onConnectionStateChange: (reconnecting: boolean) => void;
  micEnabled: boolean;
  camEnabled: boolean;
}) {
  const room = useRoomContext();
  const avatarVideoElRef = useRef<HTMLVideoElement | null>(null);
  const tracks = useTracks(
    [
      Track.Source.Camera,
      Track.Source.Microphone,
      Track.Source.ScreenShare,
      Track.Source.Unknown,
    ],
    { onlySubscribed: false }
  );
  const { localParticipant } = useLocalParticipant();

  // iOS Safari 17+ / 모바일 브라우저 스피커폰(play-and-record) 라우팅 및 자동재생 잠금 해제
  useEffect(() => {
    const forceSpeakerphoneSession = () => {
      try {
        const navWithSession = navigator as unknown as {
          audioSession?: { type: string };
        };
        if (navWithSession.audioSession) {
          navWithSession.audioSession.type = "play-and-record";
        }
      } catch {
        // ignore
      }
    };

    const syncPlaybackState = () => {
      onAudioPlaybackBlocked(!room.canPlaybackAudio);
    };
    const unlockAudio = () => {
      forceSpeakerphoneSession();
      avatarVideoElRef.current?.play().catch(() => {});
      room
        .startAudio()
        .then(() => {
          onAudioPlaybackBlocked(!room.canPlaybackAudio);
        })
        .catch(() => {
          onAudioPlaybackBlocked(!room.canPlaybackAudio);
        });
    };

    const handleReconnecting = () => onConnectionStateChange(true);
    const handleReconnected = () => onConnectionStateChange(false);

    unlockAudio();
    onProvideAudioUnlocker(unlockAudio);
    room.on(RoomEvent.AudioPlaybackStatusChanged, syncPlaybackState);
    room.on(RoomEvent.Reconnecting, handleReconnecting);
    room.on(RoomEvent.Reconnected, handleReconnected);
    window.addEventListener("pointerdown", unlockAudio, { passive: true });
    window.addEventListener("touchstart", unlockAudio, { passive: true });

    return () => {
      onProvideAudioUnlocker(null);
      room.off(RoomEvent.AudioPlaybackStatusChanged, syncPlaybackState);
      room.off(RoomEvent.Reconnecting, handleReconnecting);
      room.off(RoomEvent.Reconnected, handleReconnected);
      window.removeEventListener("pointerdown", unlockAudio);
      window.removeEventListener("touchstart", unlockAudio);
    };
  }, [room, onAudioPlaybackBlocked, onProvideAudioUnlocker, onConnectionStateChange]);

  useEffect(() => {
    localParticipant
      .setMicrophoneEnabled(
        micEnabled,
        micEnabled
          ? {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            }
          : undefined
      )
      .catch(() => {});
  }, [localParticipant, micEnabled]);

  // WebRTC PeerConnection에 비디오 트랙도 함께 활성화하여 Android/iOS OS가 수화기(Earpiece) 대신 하단 메인 스피커폰(VideoChat Loudspeaker)으로 출력하도록 강제
  useEffect(() => {
    localParticipant
      .setCameraEnabled(
        camEnabled,
        camEnabled
          ? {
              facingMode: "user",
              resolution: { width: 320, height: 420, frameRate: 15 },
            }
          : undefined
      )
      .catch(() => {});
  }, [localParticipant, camEnabled]);

  useEffect(() => {
    const sendFn = (text: string) => {
      try {
        const bytes = new TextEncoder().encode(text);
        localParticipant
          .publishData(bytes, { reliable: true, topic: "child-chat" })
          .catch(() => {});
      } catch {
        // ignore
      }
    };
    onProvideChatSender(sendFn);
    return () => onProvideChatSender(null);
  }, [localParticipant, onProvideChatSender]);

  // 실제 구독 완료된 원격 아바타 비디오 트랙만 추출하여 muted + playsInline + autoPlay <video>에 직접 바인딩
  // (Simli처럼 4~5초 뒤 트랙이 도착해도 모바일 자동재생 차단에 걸리지 않고 첫 프레임 디코딩 완료 즉시 표시됨)
  const subscribedAvatarVideoTrack =
    tracks.find(
      (t) =>
        !t.participant.isLocal &&
        t.publication?.kind === Track.Kind.Video &&
        t.publication?.isSubscribed &&
        Boolean(t.publication?.track)
    )?.publication?.track ?? null;

  useEffect(() => {
    const el = avatarVideoElRef.current;
    if (!subscribedAvatarVideoTrack || !el) {
      onAvatarReady(false);
      return;
    }

    let cancelled = false;
    const markIfDecoded = () => {
      if (!cancelled && el.videoWidth > 0 && el.readyState >= 2) {
        onAvatarReady(true);
      }
    };

    subscribedAvatarVideoTrack.attach(el);
    el.muted = true;
    el.playsInline = true;
    el.play().then(markIfDecoded).catch(() => {});

    el.addEventListener("loadeddata", markIfDecoded);
    el.addEventListener("playing", markIfDecoded);
    const framePoll = setInterval(() => {
      if (el.paused) {
        el.play().catch(() => {});
      }
      markIfDecoded();
    }, 150);

    return () => {
      cancelled = true;
      clearInterval(framePoll);
      el.removeEventListener("loadeddata", markIfDecoded);
      el.removeEventListener("playing", markIfDecoded);
      try {
        subscribedAvatarVideoTrack.detach(el);
      } catch {
        // ignore
      }
      onAvatarReady(false);
    };
  }, [subscribedAvatarVideoTrack, onAvatarReady]);

  // LiveKit이 관리하는 단일 로컬 마이크/카메라 트랙 및 원격 오디오 트랙을 상위 컴포넌트로 전달
  const localMicMediaTrack =
    tracks.find((t) => t.participant.isLocal && t.publication?.kind === Track.Kind.Audio)
      ?.publication?.track?.mediaStreamTrack ?? null;

  useEffect(() => {
    onLocalMicTrack(localMicMediaTrack);
    return () => onLocalMicTrack(null);
  }, [localMicMediaTrack, onLocalMicTrack]);

  const localCamMediaTrack =
    tracks.find((t) => t.participant.isLocal && t.publication?.kind === Track.Kind.Video)
      ?.publication?.track?.mediaStreamTrack ?? null;

  useEffect(() => {
    onLocalCamTrack(localCamMediaTrack);
    return () => onLocalCamTrack(null);
  }, [localCamMediaTrack, onLocalCamTrack]);

  const remoteAudioMediaTracks = tracks
    .filter((t) => !t.participant.isLocal && t.publication?.kind === Track.Kind.Audio)
    .map((t) => t.publication?.track?.mediaStreamTrack)
    .filter((t): t is MediaStreamTrack => Boolean(t));
  const remoteAudioKey = remoteAudioMediaTracks.map((t) => `${t.id}:${t.readyState}`).join(",");

  useEffect(() => {
    onRemoteAudioTracks(remoteAudioMediaTracks);
    if (remoteAudioMediaTracks.length > 0 && !room.canPlaybackAudio) {
      room.startAudio().catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remoteAudioKey, onRemoteAudioTracks, room]);

  // 선물 키워드 리포트 수신
  useDataChannel("santa-report", (msg) => {
    try {
      const text = new TextDecoder().decode(msg.payload);
      const parsed = JSON.parse(text);
      onRemoteReport(parsed);
    } catch {
      // ignore
    }
  });

  // 백엔드 산타 AI 및 아이 음성 인식 실시간 자막 수신 (중간 인식 + 최종 확정 모두 지원)
  useDataChannel("santa-transcript", (msg) => {
    try {
      const text = new TextDecoder().decode(msg.payload);
      const parsed = JSON.parse(text) as {
        speaker?: "santa" | "child";
        text?: string;
        isFinal?: boolean;
      };
      if (parsed.speaker && parsed.text) {
        onRemoteTranscript(parsed.speaker, parsed.text, parsed.isFinal);
      }
    } catch {
      // ignore
    }
  });

  // 백엔드 산타 AI 마무리 인사 완료 후 자동 통화 종료 신호('santa-end-call' 토픽) 수신
  useDataChannel("santa-end-call", (msg) => {
    let agentReason = "";
    try {
      agentReason = String(JSON.parse(new TextDecoder().decode(msg.payload)).reason || "");
    } catch {
      // 이유를 읽지 못해도 통화는 끝낸다
    }
    onRemoteEndCall(agentReason);
  });

  return (
    <video
      ref={avatarVideoElRef}
      autoPlay
      playsInline
      muted
      className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-300 ${
        subscribedAvatarVideoTrack ? "opacity-100" : "opacity-0"
      }`}
    />
  );
}

/** 관리자 통화 품질 지표에 쓰는 종료 이유: 종료 버튼 · 작별 인사 · 오랜 침묵 · 시간 소진 */
type CallEndReason = "user_hangup" | "santa_farewell" | "silence_wrapup" | "balance_exhausted";

/** 산타가 다른 친구와 통화 중일 때 자동으로 다시 거는 간격(초) */
const BUSY_RETRY_SEC = 20;

/** 연결 뒤 산타 목소리를 기다리는 시간(초). 실시간 아바타는 준비에 최대 17초쯤 걸려 더 기다린다 */
const SANTA_ANSWER_TIMEOUT_SEC = { loop: 20, avatar: 30 };

export default function CallPage() {
  const router = useRouter();
  const {
    isHydrated,
    note,
    activeProfileId,
    setReport,
    appendReportToHistory,
    setRecordedVideo,
    parentUnlocked,
    unlockParentGate,
    refreshCommerceStatus,
  } = useSantaSession();

  const displayName =
    note.childName && note.childName !== "우리 아이" ? note.childName : "";
  const avatarMode =
    (process.env.NODE_ENV === "production" && PRODUCTION_AVATAR_PROVIDER) ||
    note.avatarProvider ||
    DEFAULT_AVATAR_PROVIDER;

  const [connDetails, setConnDetails] = useState<ConnectionDetailsResponse | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [accessBlock, setAccessBlock] = useState<{
    code:
      | "INSUFFICIENT_BALANCE"
      | "CONCURRENT_CALL_ACTIVE"
      | "LOGIN_REQUIRED_FOR_CALL"
      | "SANTA_BUSY"
      | "SANTA_NO_ANSWER";
    message: string;
  } | null>(null);
  const [busyRetryIn, setBusyRetryIn] = useState(BUSY_RETRY_SEC);
  const tokenFetchInFlightRef = useRef(false);
  const [showStoreGate, setShowStoreGate] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [timeWarningBanner, setTimeWarningBanner] = useState<string | null>(null);
  const [isReconnecting, setIsReconnecting] = useState(false);

  const callSessionIdRef = useRef<string | null>(null);
  const conversationStartedSentRef = useRef(false);
  // 이번 통화에서 산타 대사가 한 번이라도 도착했는지
  const santaHeardRef = useRef(false);
  const sessionSettledRef = useRef(false);
  const warningShownRef = useRef<{ w60: boolean; w30: boolean }>({ w60: false, w30: false });

  // idle: URL 확인 전 / waiting: 예약 시간 대기 / ringing: 산타 수신 전화 / dialing: 연결 중
  const [callPhase, setCallPhase] = useState<
    "idle" | "waiting" | "ringing" | "dialing" | "connected" | "ending"
  >("idle");
  const [isIncomingCall, setIsIncomingCall] = useState(false);
  // 예약 수신 전화의 벨이 울릴 시각(epoch ms). 화면이 잠깐 멈췄다 돌아와도 시계 기준으로 맞춘다
  const incomingAtMsRef = useRef(0);
  const [incomingRemainSec, setIncomingRemainSec] = useState(0);
  const [hasRemoteAvatarVideo, setHasRemoteAvatarVideo] = useState(false);

  const [ringMuted, setRingMuted] = useState(false);
  const [micEnabled, setMicEnabled] = useState(true);
  const [camEnabled, setCamEnabled] = useState(true);
  const [showPromptSheet, setShowPromptSheet] = useState(false);

  const [micPermissionState, setMicPermissionState] = useState<"prompt" | "granted" | "denied">("prompt");
  const [camPermissionWarning, setCamPermissionWarning] = useState(false);
  const [audioPlaybackBlocked, setAudioPlaybackBlocked] = useState(false);
  const [localCamTrack, setLocalCamTrack] = useState<MediaStreamTrack | null>(null);
  const [speakerWebAudioReady, setSpeakerWebAudioReady] = useState(false);

  const [elapsedSec, setElapsedSec] = useState(0);
  const [santaSpeaking, setSantaSpeaking] = useState(false);
  const [santaMotionState, setSantaMotionState] = useState<
    "listening" | "nodding" | "talking" | "laughing"
  >("listening");
  const [childInputText, setChildInputText] = useState("");
  const [interimChildText, setInterimChildText] = useState("");
  // 아이가 통화에서 실제로 말한 선물만 담는다 (보호자가 적은 선물 힌트는 넣지 않음)
  const [detectedGifts, setDetectedGifts] = useState<string[]>([]);
  const [transcript, setTranscript] = useState<ChatTurn[]>([]);

  const livekitChatSenderRef = useRef<((text: string) => void) | null>(null);
  const unlockRoomAudioRef = useRef<(() => void) | null>(null);
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const childPipVideoRef = useRef<HTMLVideoElement | null>(null);
  const talkingLoopVideoRef = useRef<HTMLVideoElement | null>(null);
  const listeningLoopVideoRef = useRef<HTMLVideoElement | null>(null);
  const noddingLoopVideoRef = useRef<HTMLVideoElement | null>(null);
  const talkingCueIdxRef = useRef(0);
  const talkingPrecueTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const santaStageImgRef = useRef<HTMLImageElement | null>(null);
  const localMicTrackRef = useRef<MediaStreamTrack | null>(null);
  const remoteAudioTracksRef = useRef<MediaStreamTrack[]>([]);
  const initialTokenFetchedRef = useRef(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const endCallFnRef = useRef<(reason: CallEndReason) => void>(() => {});

  // 캔버스 렌더링 루프에서 최신 상태를 참조하기 위한 Ref
  const latestStateRef = useRef({
    elapsedSec: 0,
    santaSpeaking: false,
    santaMotionState: "listening" as "listening" | "nodding" | "talking" | "laughing",
    latestSantaMessage: "호호호! 반갑구나!",
    latestChildMessage: "",
    displayName: "",
    camEnabled: true,
    micEnabled: true,
  });

  const formatTime = (sec: number) => {
    const m = Math.floor(sec / 60)
      .toString()
      .padStart(2, "0");
    const s = (sec % 60).toString().padStart(2, "0");
    return `${m}:${s}`;
  };

  const handleCamPermissionDenied = useCallback(() => {
    setCamEnabled(false);
    setCamPermissionWarning(true);
    setTimeout(() => setCamPermissionWarning(false), 4000);
  }, []);

  const handleProvideChatSender = useCallback(
    (sender: ((text: string) => void) | null) => {
      livekitChatSenderRef.current = sender;
    },
    []
  );

  // 발신 연결 중일 때 부드러운 전화 연결음 재생 (걸려온 전화를 받은 뒤에는 생략)
  useOutgoingDialTone(
    callPhase === "dialing" && !isIncomingCall && accessBlock?.code !== "SANTA_NO_ANSWER",
    ringMuted
  );
  useIncomingRingtone(callPhase === "ringing", ringMuted);

  // 홈의 '먼저 전화 걸려오기'는 /call?incoming=초, 이브 예약 전화는 /call?incomingAt=시각(epoch ms)로 진입.
  // 첫 페인트 전에 단계를 정해 연결음·화면 깜빡임 방지
  useLayoutEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const rawDelay = params.get("incoming");
    const rawAt = params.get("incomingAt");
    const delaySec = rawDelay === null ? NaN : Number(rawDelay);
    const atMs = rawAt === null ? NaN : Number(rawAt);
    let targetMs = NaN;
    if (Number.isFinite(atMs) && atMs > 0 && atMs - Date.now() <= MAX_INCOMING_WAIT_MS) {
      targetMs = atMs;
    } else if (Number.isFinite(delaySec) && delaySec >= 0) {
      targetMs = Date.now() + delaySec * 1000;
    }
    if (rawAt !== null && !Number.isFinite(targetMs)) {
      // 12시간 넘게 남았거나 잘못된 예약 링크는 바로 걸지 않고 홈으로 돌려보낸다
      router.replace("/");
      return;
    }
    if (Number.isFinite(targetMs)) {
      incomingAtMsRef.current = targetMs;
      setIsIncomingCall(true);
      const remainMs = targetMs - Date.now();
      setIncomingRemainSec(Math.max(0, Math.ceil(remainMs / 1000)));
      setCallPhase(remainMs > 0 ? "waiting" : "ringing");
    } else {
      setCallPhase("dialing");
    }
    // 첫 진입 때 한 번만 URL을 읽는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 예약한 시각이 되면 벨 울리기. 오래 기다리는 동안 타이머가 늦어져도 1초마다 실제 시계로 확인한다
  useEffect(() => {
    if (callPhase !== "waiting") return;
    const tick = () => {
      const remainMs = incomingAtMsRef.current - Date.now();
      if (remainMs <= 0) {
        setIncomingRemainSec(0);
        setCallPhase("ringing");
      } else {
        setIncomingRemainSec(Math.ceil(remainMs / 1000));
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [callPhase]);

  // 예약 대기·벨 울림 중에는 화면이 꺼지지 않게 잡아 둔다 (화면이 꺼지면 브라우저가 벨을 울리지 못함)
  useEffect(() => {
    if (callPhase !== "waiting" && callPhase !== "ringing") return;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> };
    };
    if (!nav.wakeLock) return;
    let sentinel: { release: () => Promise<void> } | null = null;
    let cancelled = false;
    const acquire = () => {
      nav.wakeLock
        ?.request("screen")
        .then((s) => {
          if (cancelled) s.release().catch(() => {});
          else sentinel = s;
        })
        .catch(() => {});
    };
    // 다른 앱에 다녀오면 잠금이 풀리므로 화면에 다시 보일 때 다시 잡는다
    const onVisible = () => {
      if (document.visibilityState === "visible") acquire();
    };
    acquire();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      sentinel?.release().catch(() => {});
    };
  }, [callPhase]);

  // 마이크 권한 수동 재시도 (이중 마이크 점유로 인한 에코 캔슬레이션 해제를 막기 위해 확인 직후 즉시 트랙을 닫고 LiveKit 단독 점유 유지)
  const requestMicPermission = useCallback(async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      stream.getTracks().forEach((t) => t.stop());
      setMicPermissionState("granted");
      setMicEnabled(true);
    } catch {
      setMicPermissionState("denied");
      setMicEnabled(false);
      setShowPromptSheet(true);
    }
  }, []);

  const handleLocalMicTrack = useCallback((track: MediaStreamTrack | null) => {
    localMicTrackRef.current = track;
    if (track) {
      setMicPermissionState("granted");
    }
  }, []);

  const handleLocalCamTrack = useCallback((track: MediaStreamTrack | null) => {
    setLocalCamTrack(track);
  }, []);

  const handleRemoteAudioTracks = useCallback((tracks: MediaStreamTrack[]) => {
    remoteAudioTracksRef.current = tracks;
  }, []);

  const handleProvideAudioUnlocker = useCallback((unlocker: (() => void) | null) => {
    unlockRoomAudioRef.current = unlocker;
  }, []);

  const handleMediaDeviceFailure = useCallback(() => {
    setMicPermissionState("denied");
    setMicEnabled(false);
    setShowPromptSheet(true);
  }, []);

  const sendSessionEvent = useCallback(
    async (
      event: "connected" | "conversation_started" | "heartbeat" | "failed" | "end",
      reason?: string
    ) => {
      const sid = callSessionIdRef.current;
      if (!sid) return null;
      try {
        const res = await fetch(`/api/call-sessions/${sid}/event`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ event, reason }),
          keepalive: event === "end" || event === "failed",
        });
        if (!res.ok) return null;
        return (await res.json()) as {
          remainingSeconds?: number;
          warning?: "60s" | "30s" | "exhausted" | null;
        };
      } catch {
        return null;
      }
    },
    []
  );

  // LiveKit 연결 토큰 발급 + 이용권·잔여 시간·동시 통화 서버 검증
  const fetchConnectionToken = useCallback(async () => {
    // 자동 다시 걸기와 버튼이 겹쳐도 연결 요청은 한 번에 하나만 보낸다
    if (tokenFetchInFlightRef.current) return;
    tokenFetchInFlightRef.current = true;
    setConnectionError(null);
    try {
      const res = await fetch("/api/connection-details", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...note, avatarProvider: avatarMode, childProfileId: activeProfileId }),
      });
      // 약관 확인을 건너뛴 회원은 약관 화면을 한 번 거친 뒤 통화 화면으로 돌아온다
      if (res.status === 403) {
        const blocked = (await res.json().catch(() => ({}))) as { code?: string };
        if (blocked.code === "TERMS_AGREEMENT_REQUIRED") {
          const here = `${window.location.pathname}${window.location.search}`;
          router.replace(`/login/terms?next=${encodeURIComponent(here)}`);
          return;
        }
      }
      const errData =
        res.status === 402 || res.status === 409 || res.status === 503
          ? ((await res.json().catch(() => ({}))) as {
              code?: "INSUFFICIENT_BALANCE" | "CONCURRENT_CALL_ACTIVE" | "LOGIN_REQUIRED_FOR_CALL" | "SANTA_BUSY";
              error?: string;
            })
          : null;
      if (errData && (res.status !== 503 || errData.code === "SANTA_BUSY")) {
        setAccessBlock({
          code: errData.code || (res.status === 409 ? "CONCURRENT_CALL_ACTIVE" : "INSUFFICIENT_BALANCE"),
          message: errData.error || "영상통화 이용 시간이 부족합니다.",
        });
        setBusyRetryIn(BUSY_RETRY_SEC);
        return;
      }
      // 대기 화면에서 다시 걸 때 화면이 깜빡이지 않도록, 막힘 해제는 응답을 받은 뒤에 한다
      setAccessBlock(null);
      if (!res.ok) {
        throw new Error("연결 정보를 가져오지 못했습니다.");
      }
      const data = (await res.json()) as ConnectionDetailsResponse;
      callSessionIdRef.current = data.callSessionId || null;
      conversationStartedSentRef.current = false;
      santaHeardRef.current = false;
      sessionSettledRef.current = false;
      warningShownRef.current = { w60: false, w30: false };
      if (typeof data.remainingSeconds === "number") {
        setRemainingSeconds(data.remainingSeconds);
      }
      setConnDetails(data);
    } catch {
      setConnectionError("네트워크 상태를 확인한 후 다시 시도해 주세요.");
      setBusyRetryIn(BUSY_RETRY_SEC);
    } finally {
      tokenFetchInFlightRef.current = false;
    }
  }, [activeProfileId, avatarMode, note, router]);

  useEffect(() => {
    setRecordedVideo(null);
    // 녹화 캔버스에서 첫 프레임부터 실사 산타가 그려지도록 배경 이미지를 사전 로드
    if (typeof window !== "undefined") {
      const preloadImg = new window.Image();
      preloadImg.src = "/images/santa-live-stage.webp";
      santaStageImgRef.current = preloadImg;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 예약 대기(waiting)·벨 울림(ringing) 중에는 토큰을 미리 발급하지 않아 15분 TTL 만료와 동시통화 슬롯 점유를 막고,
  // localStorage 프로필 하이드레이션 후 실제 통화 연결(dialing) 시점에만 토큰을 발급한다
  useEffect(() => {
    if (!isHydrated || callPhase !== "dialing") return;
    if (!initialTokenFetchedRef.current) {
      initialTokenFetchedRef.current = true;
      void fetchConnectionToken();
    }
  }, [isHydrated, callPhase, fetchConnectionToken]);

  // 보이지 않는 모션 루프 비디오는 전환 완료(460ms) 후 자동 일시정지해 모바일 하드웨어 디코더 점유를 1개로 유지
  useEffect(() => {
    if (talkingPrecueTimerRef.current) {
      clearTimeout(talkingPrecueTimerRef.current);
      talkingPrecueTimerRef.current = null;
    }
    if (callPhase !== "connected") {
      return;
    }
    talkingPrecueTimerRef.current = setTimeout(() => {
      const curState = latestStateRef.current.santaMotionState;
      const pauseSafe = (vid: HTMLVideoElement | null) => {
        if (!vid || vid.paused) return;
        try {
          vid.pause();
        } catch {
          // ignore
        }
      };
      if (curState === "talking" || curState === "laughing") {
        pauseSafe(listeningLoopVideoRef.current);
        pauseSafe(noddingLoopVideoRef.current);
      } else if (curState === "nodding") {
        pauseSafe(talkingLoopVideoRef.current);
        pauseSafe(listeningLoopVideoRef.current);
      } else {
        pauseSafe(talkingLoopVideoRef.current);
        pauseSafe(noddingLoopVideoRef.current);
      }
    }, 460);
    return () => {
      if (talkingPrecueTimerRef.current) {
        clearTimeout(talkingPrecueTimerRef.current);
        talkingPrecueTimerRef.current = null;
      }
    };
  }, [callPhase, santaMotionState]);

  // 통화 연결 시 기본 대기 모션(Listening)만 먼저 재생해 모바일 동시 디코더 과부하 방지
  useEffect(() => {
    if (callPhase === "connected") {
      listeningLoopVideoRef.current?.play().catch(() => {});
    }
  }, [callPhase]);

  // 4종 모드별 통화 연결 전환 타이밍 제어
  // - loop / hybrid: 약 1.4초 발신 신호음 후 즉시 대안 B(시네마틱 모션 루프 스테이지)로 오픈
  // - anam / simli (단독 모드): 실제 실시간 아바타 비디오 첫 프레임이 도착할 때까지 발신 신호음 화면 유지 (최대 5.8초 안전 타임아웃)
  useEffect(() => {
    if (callPhase !== "dialing" || !connDetails) return;

    const activateConnectedPhase = () => {
      setCallPhase("connected");
      setTranscript((prev) =>
        prev.length > 0
          ? prev
          : [
              {
                id: `santa-init-${Date.now()}`,
                speaker: "santa",
                text: displayName
                  ? `호호호! 우리 ${displayName} 어린이 안녕? 북극 산타 마을에서 산타할아버지가 전화를 받았단다!`
                  : "호호호! 반갑구나! 북극 산타 마을에서 산타할아버지가 전화를 받았단다! 우리 친구 이름이 무엇이니?",
                timestamp: "00:01",
              },
            ]
      );
    };

    // 단독 아바타 모드(anam/simli)에서 이미 아바타 비디오 트랙이 도착했다면 즉시 오픈
    if ((avatarMode === "anam" || avatarMode === "simli") && hasRemoteAvatarVideo) {
      activateConnectedPhase();
      return;
    }

    const waitMs =
      avatarMode === "loop" || avatarMode === "hybrid" || connDetails.demoMode
        ? 1400
        : 5800;

    const timer = setTimeout(activateConnectedPhase, waitMs);
    return () => clearTimeout(timer);
  }, [
    callPhase,
    connDetails,
    avatarMode,
    hasRemoteAvatarVideo,
    displayName,
  ]);

  // 통화 시간 타이머 + 서버 기준 하트비트(5초) · 60/30초 안내 · 소진 시 자연 종료
  useEffect(() => {
    if (callPhase !== "connected") return;
    sendSessionEvent("connected");

    const secInterval = setInterval(() => {
      setElapsedSec((prev) => prev + 1);
      if (conversationStartedSentRef.current) {
        setRemainingSeconds((prev) => (prev !== null ? Math.max(0, prev - 1) : null));
      }
    }, 1000);

    const hbInterval = setInterval(async () => {
      const data = await sendSessionEvent("heartbeat");
      if (!data) return;
      if (typeof data.remainingSeconds === "number") {
        setRemainingSeconds(data.remainingSeconds);
      }
      if (data.warning === "60s" && !warningShownRef.current.w60) {
        warningShownRef.current.w60 = true;
        setTimeWarningBanner("루돌프 썰매 출발까지 약 1분 남았어요");
        setTimeout(() => setTimeWarningBanner(null), 5000);
      } else if (data.warning === "30s" && !warningShownRef.current.w30) {
        warningShownRef.current.w30 = true;
        setTimeWarningBanner("곧 산타할아버지가 선물을 실으러 가요 · 30초 남았어요");
        setTimeout(() => setTimeWarningBanner(null), 5000);
      } else if (data.warning === "exhausted") {
        setTimeWarningBanner("오늘의 산타 통화 시간이 모두 끝나 인사하고 있어요");
        setTimeout(() => {
          endCallFnRef.current("balance_exhausted");
        }, 1200);
      }
    }, 5000);

    return () => {
      clearInterval(secInterval);
      clearInterval(hbInterval);
    };
  }, [callPhase, sendSessionEvent]);

  // 실제 산타 음성 발화 또는 데모 연결 시 '대화 시작' 마킹 (연결 실패·대화 시작 전 종료 시 0초 차감 보장)
  useEffect(() => {
    if (callPhase !== "connected" || conversationStartedSentRef.current) return;
    if (santaSpeaking || connDetails?.demoMode) {
      conversationStartedSentRef.current = true;
      sendSessionEvent("conversation_started");
    }
  }, [callPhase, santaSpeaking, connDetails?.demoMode, sendSessionEvent]);

  // 산타(통화 서버)가 들어오지 않거나 말을 하지 않으면, 조용한 화면에 아이를 두지 않고 다시 걸도록 안내한다.
  // 대화 시작 전이라 통화 시간은 차감되지 않는다.
  useEffect(() => {
    if (callPhase !== "connected" || !connDetails || connDetails.demoMode) return;
    const waitSec =
      avatarMode === "loop" ? SANTA_ANSWER_TIMEOUT_SEC.loop : SANTA_ANSWER_TIMEOUT_SEC.avatar;
    const timer = setTimeout(() => {
      if (conversationStartedSentRef.current || santaHeardRef.current || sessionSettledRef.current) return;
      // 산타 소리는 오는데 브라우저가 재생을 막은 경우는 화면의 '목소리 켜기' 버튼으로 해결한다
      if (audioPlaybackBlocked && remoteAudioTracksRef.current.length > 0) return;
      sessionSettledRef.current = true;
      void sendSessionEvent("failed", "santa_no_answer");
      setConnDetails(null);
      setElapsedSec(0);
      setCallPhase("dialing");
      setAccessBlock({ code: "SANTA_NO_ANSWER", message: "" });
    }, waitSec * 1000);
    return () => clearTimeout(timer);
  }, [callPhase, connDetails, avatarMode, audioPlaybackBlocked, sendSessionEvent]);

  // 비정상 종료(브라우저 닫기/새로고침) 시 sendBeacon으로 서버 측 사용량 정산
  useEffect(() => {
    const handleUnload = () => {
      const sid = callSessionIdRef.current;
      if (!sid || sessionSettledRef.current) return;
      sessionSettledRef.current = true;
      const payload = JSON.stringify({
        event: conversationStartedSentRef.current ? "end" : "failed",
        reason: "page_unload",
      });
      if (typeof navigator !== "undefined" && navigator.sendBeacon) {
        navigator.sendBeacon(
          `/api/call-sessions/${sid}/event`,
          new Blob([payload], { type: "application/json" })
        );
      }
    };
    window.addEventListener("pagehide", handleUnload);
    window.addEventListener("beforeunload", handleUnload);
    return () => {
      window.removeEventListener("pagehide", handleUnload);
      window.removeEventListener("beforeunload", handleUnload);
    };
  }, []);

  const latestTurn = transcript[transcript.length - 1];
  const latestSantaMessage =
    [...transcript].reverse().find((t) => t.speaker === "santa")?.text ||
    "호호호! 반갑구나! 산타할아버지 목소리 잘 들리니?";
  const latestChildMessage =
    [...transcript].reverse().find((t) => t.speaker === "child")?.text || "";

  useEffect(() => {
    latestStateRef.current = {
      elapsedSec,
      santaSpeaking,
      santaMotionState,
      latestSantaMessage,
      latestChildMessage,
      displayName: displayName || "우리 아이",
      camEnabled,
      micEnabled,
    };
  }, [
    elapsedSec,
    santaSpeaking,
    santaMotionState,
    latestSantaMessage,
    latestChildMessage,
    displayName,
    camEnabled,
    micEnabled,
  ]);

  // ============================================================================
  // 통화 하이라이트 영상(산타 화면 + 아이 PIP + 마법 이펙트 + 자막 + 음성) 자동 녹화
  // ============================================================================
  useEffect(() => {
    if (callPhase !== "connected" || typeof window === "undefined") return;
    if (typeof MediaRecorder === "undefined") return;

    const canvas = document.createElement("canvas");
    canvas.width = 540;
    canvas.height = 960;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let frameCount = 0;

    // 비디오/이미지가 찌그러지지 않도록(오이 현상 방지) CSS object-fit: cover 와 동일하게 중앙 크롭하여 그리는 헬퍼
    const drawImageCover = (
      source: CanvasImageSource,
      srcW: number,
      srcH: number,
      dstX: number,
      dstY: number,
      dstW: number,
      dstH: number
    ) => {
      if (srcW <= 0 || srcH <= 0) return;
      const srcRatio = srcW / srcH;
      const dstRatio = dstW / dstH;
      let sx = 0;
      let sy = 0;
      let sw = srcW;
      let sh = srcH;

      if (srcRatio > dstRatio) {
        sw = srcH * dstRatio;
        sx = (srcW - sw) / 2;
      } else {
        sh = srcW / dstRatio;
        sy = (srcH - sh) / 2;
      }

      ctx.drawImage(source, sx, sy, sw, sh, dstX, dstY, dstW, dstH);
    };

    // 캔버스 합성 드로잉 루프 (20fps)
    const drawCompositeFrame = () => {
      frameCount += 1;
      const st = latestStateRef.current;

      // 1. 배경 클리어 (#0A0F1D)
      ctx.fillStyle = "#0A0F1D";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // 2. 산타할아버지 메인 화면 렌더링 (이모티콘 없이 100% 실사 아바타/모션루프 영상만 합성)
      let drewSantaStage = false;

      // (우선순위 1) 실시간 WebRTC 아바타 비디오 트랙 (Anam / Simli / Hybrid 연결 완료 시)
      if (stageContainerRef.current && avatarMode !== "loop") {
        const videos = stageContainerRef.current.querySelectorAll("video");
        videos.forEach((v) => {
          if (
            !drewSantaStage &&
            v !== childPipVideoRef.current &&
            v !== talkingLoopVideoRef.current &&
            v !== listeningLoopVideoRef.current &&
            v !== noddingLoopVideoRef.current &&
            v.readyState >= 2 &&
            v.videoWidth > 0 &&
            v.videoHeight > 0
          ) {
            try {
              drawImageCover(
                v,
                v.videoWidth,
                v.videoHeight,
                0,
                0,
                canvas.width,
                canvas.height
              );
              drewSantaStage = true;
            } catch {
              // ignore
            }
          }
        });
      }

      // (우선순위 2) 3종 포즈 매칭 모션 루프 비디오 (대안 B 단독 모드 또는 WebRTC 연결 전 구간)
      if (!drewSantaStage) {
        const stateVidMap = {
          laughing: talkingLoopVideoRef.current,
          talking: talkingLoopVideoRef.current,
          nodding: noddingLoopVideoRef.current,
          listening: listeningLoopVideoRef.current,
        };
        const orderedCandidates = [
          stateVidMap[st.santaMotionState],
          talkingLoopVideoRef.current,
          listeningLoopVideoRef.current,
          noddingLoopVideoRef.current,
        ];
        const candidateVid =
          orderedCandidates.find(
            (v) => v && v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0
          ) || null;

        if (candidateVid) {
          try {
            drawImageCover(
              candidateVid,
              candidateVid.videoWidth,
              candidateVid.videoHeight,
              0,
              0,
              canvas.width,
              canvas.height
            );
            drewSantaStage = true;
          } catch {
            // ignore
          }
        }
      }

      // (우선순위 3) 비디오 첫 프레임 디코딩 직전 0초 구간의 사전 로드된 실사 산타 이미지
      if (!drewSantaStage) {
        const preloadImg = santaStageImgRef.current;
        if (preloadImg && preloadImg.complete && preloadImg.naturalWidth > 0) {
          try {
            drawImageCover(
              preloadImg,
              preloadImg.naturalWidth,
              preloadImg.naturalHeight,
              0,
              0,
              canvas.width,
              canvas.height
            );
            drewSantaStage = true;
          } catch {
            // ignore
          }
        }
      }

      // 3. 상단 상태 배지 & 타이머
      ctx.fillStyle = "rgba(17, 24, 39, 0.82)";
      ctx.beginPath();
      ctx.roundRect(28, 32, 195, 40, 20);
      ctx.fill();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.15)";
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = "#34D399";
      ctx.beginPath();
      ctx.arc(48, 52, 5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#F9F6F0";
      ctx.font = "bold 14px sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(`산타할아버지 · ${formatTime(st.elapsedSec)}`, 62, 53);

      // 4. 우측 상단 우리 아이 전면 카메라 PIP 합성 (비율 왜곡 없는 중앙 크롭)
      const pipVid = childPipVideoRef.current;
      if (
        st.camEnabled &&
        pipVid &&
        pipVid.readyState >= 2 &&
        pipVid.videoWidth > 0 &&
        pipVid.videoHeight > 0
      ) {
        const pipX = 382;
        const pipY = 32;
        const pipW = 130;
        const pipH = 174;

        ctx.save();
        ctx.beginPath();
        ctx.roundRect(pipX, pipY, pipW, pipH, 18);
        ctx.clip();

        // 좌우 반전(거울 모드) + 비율 유지 그리기
        ctx.translate(pipX + pipW, pipY);
        ctx.scale(-1, 1);
        drawImageCover(pipVid, pipVid.videoWidth, pipVid.videoHeight, 0, 0, pipW, pipH);
        ctx.restore();

        ctx.beginPath();
        ctx.roundRect(pipX, pipY, pipW, pipH, 18);
        ctx.strokeStyle = "#DFBC68";
        ctx.lineWidth = 2.6;
        ctx.stroke();

        ctx.beginPath();
        ctx.roundRect(pipX - 3, pipY - 3, pipW + 6, pipH + 6, 21);
        ctx.strokeStyle = "rgba(248, 231, 180, 0.35)";
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = "rgba(10, 17, 32, 0.72)";
        ctx.beginPath();
        ctx.roundRect(pipX + 8, pipY + pipH - 28, pipW - 16, 20, 6);
        ctx.fill();

        ctx.fillStyle = "#F9F6F0";
        ctx.font = "bold 11px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(st.displayName, pipX + pipW / 2, pipY + pipH - 17);
      }

      // 4-b. 크리스마스 황금 이중 액자 프레임 & 모서리 북극성 장식 + 상단 추억 날짜 배지
      ctx.save();
      ctx.strokeStyle = "rgba(223, 188, 104, 0.55)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(10, 10, canvas.width - 20, canvas.height - 20, 26);
      ctx.stroke();

      ctx.strokeStyle = "rgba(248, 231, 180, 0.25)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(16, 16, canvas.width - 32, canvas.height - 32, 22);
      ctx.stroke();

      const drawCornerStar = (cx: number, cy: number, r: number) => {
        ctx.fillStyle = "#F8E7B4";
        ctx.beginPath();
        ctx.moveTo(cx, cy - r);
        ctx.lineTo(cx + r * 0.28, cy - r * 0.28);
        ctx.lineTo(cx + r, cy);
        ctx.lineTo(cx + r * 0.28, cy + r * 0.28);
        ctx.lineTo(cx, cy + r);
        ctx.lineTo(cx - r * 0.28, cy + r * 0.28);
        ctx.lineTo(cx - r, cy);
        ctx.lineTo(cx - r * 0.28, cy - r * 0.28);
        ctx.closePath();
        ctx.fill();
      };
      drawCornerStar(26, 26, 6.5);
      drawCornerStar(canvas.width - 26, 26, 6.5);
      drawCornerStar(26, canvas.height - 26, 6.5);
      drawCornerStar(canvas.width - 26, canvas.height - 26, 6.5);

      const nowDate = new Date();
      const dateStamp = `${nowDate.getFullYear()}.${String(nowDate.getMonth() + 1).padStart(2, "0")}.${String(
        nowDate.getDate()
      ).padStart(2, "0")}`;
      ctx.fillStyle = "rgba(10, 17, 32, 0.72)";
      ctx.beginPath();
      ctx.roundRect(34, 34, 248, 46, 14);
      ctx.fill();
      ctx.strokeStyle = "rgba(223, 188, 104, 0.42)";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.textAlign = "left";
      ctx.fillStyle = "#EDD18B";
      ctx.font = "bold 11px sans-serif";
      ctx.fillText("✦ NORTH POLE LIVE", 48, 53);
      ctx.fillStyle = "#F7F2E7";
      ctx.font = "600 12px sans-serif";
      ctx.fillText(`${st.displayName}의 산타 통화 · ${dateStamp}`, 48, 71);
      ctx.restore();

      // 5. 하단 실시간 자막 박스 합성 (부모님 추억 영상용)
      ctx.fillStyle = "rgba(17, 24, 39, 0.88)";
      ctx.beginPath();
      ctx.roundRect(28, 745, 484, 165, 22);
      ctx.fill();
      ctx.strokeStyle = "rgba(212, 175, 55, 0.35)";
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.fillStyle = "#D4AF37";
      ctx.font = "bold 13px sans-serif";
      ctx.textAlign = "left";
      ctx.fillText("🎅 산타할아버지", 48, 775);

      ctx.fillStyle = "#F9F6F0";
      ctx.font = "500 15px sans-serif";
      const msg = st.latestSantaMessage;
      const line1 = msg.slice(0, 28);
      const line2 = msg.slice(28, 56);
      const line3 = msg.slice(56, 84);
      ctx.fillText(line1, 48, 804);
      if (line2) ctx.fillText(line2, 48, 828);
      if (line3) ctx.fillText(line3 + (msg.length > 84 ? "..." : ""), 48, 852);

      if (st.latestChildMessage) {
        ctx.fillStyle = "#D4AF37";
        ctx.font = "500 13px sans-serif";
        ctx.fillText(
          `🧒 ${st.displayName}: ${st.latestChildMessage.slice(0, 30)}`,
          48,
          886
        );
      }

      // 6. 맨 아래 산타링 브랜드 워터마크 (공유 시 자연 유입용)
      const displayHost =
        window.location.host && !window.location.host.startsWith("localhost") && !window.location.host.startsWith("127.0.0.1")
          ? window.location.host
          : "santaring.app";
      ctx.fillStyle = "rgba(10, 17, 32, 0.84)";
      ctx.beginPath();
      ctx.roundRect(canvas.width / 2 - 112, 913, 224, 30, 15);
      ctx.fill();
      ctx.strokeStyle = "rgba(223, 188, 104, 0.45)";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.textAlign = "center";
      ctx.fillStyle = "#EDD18B";
      ctx.font = "bold 12.5px sans-serif";
      ctx.fillText(`✦ SantaRing · ${displayHost}`, canvas.width / 2, 933);
      ctx.textAlign = "left";
    };

    drawCompositeFrame();
    const drawInterval = setInterval(drawCompositeFrame, 50);

    // 캔버스 비디오 스트림 + 복제(clone)된 오디오 트랙 결합
    // 주의: <RoomAudioRenderer>의 원본 <audio>.srcObject에 직접 createMediaStreamSource를 연결하면
    // 모바일/WebKit 및 일부 Chromium에서 스피커 출력이 무음 처리되거나 WebRTC 에코 캔슬레이션(AEC)이 깨지므로,
    // 반드시 track.clone() 복제본만 WebAudio 분석기 및 MediaRecorder에 연결합니다.
    let audioCtx: AudioContext | null = null;
    let audioScanInterval: ReturnType<typeof setInterval> | null = null;
    let pendingTransitionTimer: ReturnType<typeof setTimeout> | null = null;
    let resumeAudioContext: (() => void) | null = null;
    const clonedRemoteMap = new Map<
      string,
      { clone: MediaStreamTrack; source: MediaStreamAudioSourceNode }
    >();
    let clonedMicEntry: {
      origId: string;
      clone: MediaStreamTrack;
      source: MediaStreamAudioSourceNode;
    } | null = null;

    const cleanupClonedTracks = () => {
      clonedRemoteMap.forEach((entry) => {
        try {
          entry.source.disconnect();
        } catch {
          // ignore
        }
        try {
          entry.clone.stop();
        } catch {
          // ignore
        }
      });
      clonedRemoteMap.clear();
      if (clonedMicEntry) {
        try {
          clonedMicEntry.source.disconnect();
        } catch {
          // ignore
        }
        try {
          clonedMicEntry.clone.stop();
        } catch {
          // ignore
        }
        clonedMicEntry = null;
      }
    };

    try {
      const canvasStream = canvas.captureStream(20);
      const combinedTracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

      if (AudioCtx) {
        try {
          audioCtx = new AudioCtx({ latencyHint: "playback" });
        } catch {
          audioCtx = new AudioCtx();
        }
        // 모바일(iOS Safari / Android Chrome)에서 자동 suspended 방지: 즉시 resume 및 사용자 제스처 시 재시도
        resumeAudioContext = () => {
          if (audioCtx && audioCtx.state === "suspended") {
            audioCtx.resume().catch(() => {});
          }
        };
        resumeAudioContext();
        window.addEventListener("pointerdown", resumeAudioContext, { passive: true });
        window.addEventListener("touchstart", resumeAudioContext, { passive: true });

        const dest = audioCtx.createMediaStreamDestination();

        // 스마트폰 스피커폰 음량 극대화 + 푸근한 할아버지 중저음 온기(Warmth) 마스터링 체인:
        // Highpass(62Hz 초저역 노이즈만 제거, 남성 기본 저음 보존) -> Warmth EQ(175Hz +3.8dB 중후한 가슴 울림)
        // -> Presence EQ(2.2kHz +2.4dB 발음 명료도) -> De-Harshness Highshelf(6.2kHz -2.2dB 기계음 윤기 완화)
        // -> Compressor -> Gain(2.5x 증폭) -> 스피커 출력
        const speakerHighpass = audioCtx.createBiquadFilter();
        speakerHighpass.type = "highpass";
        speakerHighpass.frequency.value = 62;

        const speakerWarmthEq = audioCtx.createBiquadFilter();
        speakerWarmthEq.type = "peaking";
        speakerWarmthEq.frequency.value = 175;
        speakerWarmthEq.Q.value = 0.85;
        speakerWarmthEq.gain.value = 3.8;

        const speakerPresenceEq = audioCtx.createBiquadFilter();
        speakerPresenceEq.type = "peaking";
        speakerPresenceEq.frequency.value = 2200;
        speakerPresenceEq.Q.value = 0.9;
        speakerPresenceEq.gain.value = 2.4;

        const speakerSoftHighs = audioCtx.createBiquadFilter();
        speakerSoftHighs.type = "highshelf";
        speakerSoftHighs.frequency.value = 6200;
        speakerSoftHighs.gain.value = -2.2;

        const speakerCompressor = audioCtx.createDynamicsCompressor();
        speakerCompressor.threshold.value = -20;
        speakerCompressor.knee.value = 14;
        speakerCompressor.ratio.value = 6;
        speakerCompressor.attack.value = 0.004;
        speakerCompressor.release.value = 0.16;

        const speakerGain = audioCtx.createGain();
        speakerGain.gain.value = 2.5;

        speakerHighpass.connect(speakerWarmthEq);
        speakerWarmthEq.connect(speakerPresenceEq);
        speakerPresenceEq.connect(speakerSoftHighs);
        speakerSoftHighs.connect(speakerCompressor);
        speakerCompressor.connect(speakerGain);
        speakerGain.connect(audioCtx.destination);

        // 무음 오실레이터로 오디오 트랙 클럭 유지
        const silentOsc = audioCtx.createOscillator();
        const silentGain = audioCtx.createGain();
        silentGain.gain.value = 0.0001;
        silentOsc.connect(silentGain);
        silentGain.connect(dest);
        silentOsc.start();

        // 로컬 마이크(클론) 분석용 AnalyserNode
        const micAnalyser = audioCtx.createAnalyser();
        micAnalyser.fftSize = 256;
        micAnalyser.smoothingTimeConstant = 0.5;
        const micFreqBuf = new Uint8Array(micAnalyser.frequencyBinCount);

        // 원격 산타 음성(클론) 분석용 단일 AnalyserNode
        const remoteAnalyser = audioCtx.createAnalyser();
        remoteAnalyser.fftSize = 256;
        remoteAnalyser.smoothingTimeConstant = 0.4;
        const remoteFreqBuf = new Uint8Array(remoteAnalyser.frequencyBinCount);

        let lastVoiceActiveAt = 0;
        let lastChildVoiceAt = 0;
        let prevSpeaking = latestStateRef.current.santaSpeaking;
        let prevMotionState = latestStateRef.current.santaMotionState;
        let smoothedSantaEnergy = 0;
        let prevWebAudioReady = false;
        let transitionSeq = 0;

        // 포즈 일치 시점으로 완전히 시크·디코딩된 뒤(최대 320ms 대기 + 2프레임 안정화)에만
        // 레이어 투명도를 전환해 얼굴 순간이동(미완성 시크 점프)과 이중 얼굴 잔상을 원천 차단한다
        const seekAndCommitMotion = (
          vid: HTMLVideoElement | null,
          targetSec: number,
          targetState: "listening" | "nodding" | "talking" | "laughing"
        ) => {
          transitionSeq += 1;
          const seq = transitionSeq;
          if (pendingTransitionTimer) {
            clearTimeout(pendingTransitionTimer);
            pendingTransitionTimer = null;
          }
          const commit = () => {
            if (seq !== transitionSeq) return;
            if (pendingTransitionTimer) {
              clearTimeout(pendingTransitionTimer);
              pendingTransitionTimer = null;
            }
            setSantaMotionState(targetState);
          };

          if (!vid || !Number.isFinite(vid.duration) || vid.duration <= targetSec + 0.3) {
            vid?.play().catch(() => {});
            commit();
            return;
          }

          // 이미 목표 포즈와 0.12초 이내라면 불필요한 시크 없이 바로 부드럽게 크로스페이드
          if (Math.abs(vid.currentTime - targetSec) < 0.12) {
            vid.play().catch(() => {});
            requestAnimationFrame(() => requestAnimationFrame(commit));
            return;
          }

          try {
            const onSeeked = () => {
              vid.removeEventListener("seeked", onSeeked);
              vid.play().catch(() => {});
              // GPU 텍스처에 시크된 새 프레임이 실제 업로드된 뒤 크로스페이드 시작
              requestAnimationFrame(() => requestAnimationFrame(commit));
            };
            vid.addEventListener("seeked", onSeeked, { once: true });
            vid.currentTime = targetSec;
            // 모바일 H.264 디코더 시크 시간(100~260ms)을 충분히 기다려 조기 전환으로 인한 순간이동 방지
            pendingTransitionTimer = setTimeout(() => {
              vid.removeEventListener("seeked", onSeeked);
              vid.play().catch(() => {});
              commit();
            }, 320);
          } catch {
            vid.play().catch(() => {});
            commit();
          }
        };

        const syncClonedAudioAndAnalyze = () => {
          const activeAudioCtx = audioCtx;
          if (!activeAudioCtx) return;
          if (activeAudioCtx.state === "suspended") {
            activeAudioCtx.resume().catch(() => {});
          }

          // 1. LiveKit 원격 오디오 트랙 클론 동기화 (스피커폰 마스터링 증폭기 + 녹화 믹서 + 모션 분석기 동시 구동)
          const liveRemoteTracks = remoteAudioTracksRef.current.filter(
            (t) => t.readyState === "live"
          );
          const liveRemoteIds = new Set(liveRemoteTracks.map((t) => t.id));

          clonedRemoteMap.forEach((entry, id) => {
            if (!liveRemoteIds.has(id) || entry.clone.readyState === "ended") {
              try {
                entry.source.disconnect();
              } catch {
                // ignore
              }
              try {
                entry.clone.stop();
              } catch {
                // ignore
              }
              clonedRemoteMap.delete(id);
            }
          });

          liveRemoteTracks.forEach((track) => {
            if (clonedRemoteMap.has(track.id)) return;
            try {
              const clone = track.clone();
              const clonedStream = new MediaStream([clone]);
              const remoteSource = activeAudioCtx.createMediaStreamSource(clonedStream);
              remoteSource.connect(dest);
              remoteSource.connect(remoteAnalyser);
              remoteSource.connect(speakerHighpass);
              clonedRemoteMap.set(track.id, { clone, source: remoteSource });
            } catch {
              // ignore
            }
          });

          const nextWebAudioReady =
            activeAudioCtx.state === "running" && clonedRemoteMap.size > 0;
          if (nextWebAudioReady !== prevWebAudioReady) {
            prevWebAudioReady = nextWebAudioReady;
            setSpeakerWebAudioReady(nextWebAudioReady);
          }

          // 2. LiveKit 로컬 마이크 트랙 클론 동기화 (이중 getUserMedia 없이 단일 AEC 마이크 트랙 공유)
          const liveMic =
            localMicTrackRef.current && localMicTrackRef.current.readyState === "live"
              ? localMicTrackRef.current
              : null;
          if (!liveMic && clonedMicEntry) {
            try {
              clonedMicEntry.source.disconnect();
            } catch {
              // ignore
            }
            try {
              clonedMicEntry.clone.stop();
            } catch {
              // ignore
            }
            clonedMicEntry = null;
          } else if (liveMic && (!clonedMicEntry || clonedMicEntry.origId !== liveMic.id)) {
            if (clonedMicEntry) {
              try {
                clonedMicEntry.source.disconnect();
              } catch {
                // ignore
              }
              try {
                clonedMicEntry.clone.stop();
              } catch {
                // ignore
              }
            }
            try {
              const clone = liveMic.clone();
              const micSource = activeAudioCtx.createMediaStreamSource(new MediaStream([clone]));
              micSource.connect(dest);
              micSource.connect(micAnalyser);
              clonedMicEntry = { origId: liveMic.id, clone, source: micSource };
            } catch {
              clonedMicEntry = null;
            }
          }

          const now = Date.now();
          remoteAnalyser.getByteFrequencyData(remoteFreqBuf);
          let sum = 0;
          for (let i = 0; i < remoteFreqBuf.length; i += 1) {
            sum += remoteFreqBuf[i];
          }
          const santaEnergyRaw = sum / remoteFreqBuf.length;
          // 순간 잡음이나 60ms 음절 틈으로 화면이 깜빡이지 않도록 지수 이동 평균으로 부드럽게 평활화
          smoothedSantaEnergy = smoothedSantaEnergy * 0.4 + santaEnergyRaw * 0.6;
          const santaEnergy = smoothedSantaEnergy;

          let childEnergy = 0;
          if (clonedMicEntry && latestStateRef.current.micEnabled) {
            micAnalyser.getByteFrequencyData(micFreqBuf);
            let micSum = 0;
            for (let i = 0; i < micFreqBuf.length; i += 1) {
              micSum += micFreqBuf[i];
            }
            childEnergy = micSum / micFreqBuf.length;
          }

          let nextSpeaking = prevSpeaking;
          let nextMotionState = prevMotionState;

          if (santaEnergy > 5.5) {
            lastVoiceActiveAt = now;
            nextSpeaking = true;

            // 음절 에너지 크기에 비례하여 발화 비디오 재생 속도(0.92x ~ 1.10x)를 미세 조절해 자연스러운 박자감 유지
            const dynamicRate = Math.min(1.1, Math.max(0.92, 0.91 + (santaEnergy / 44) * 0.18));
            if (talkingLoopVideoRef.current) {
              talkingLoopVideoRef.current.playbackRate = dynamicRate;
            }
            // laughing 클립(얼굴 각도 오차 RMSE 23.17)의 순간이동 전환을 막기 위해
            // 발화 중에는 고개 각도가 맞춰진 확장 발화 영상(talking)으로 일관되게 유지한다
            nextMotionState = "talking";
          } else if (now - lastVoiceActiveAt > 680) {
            // 문장 사이 자연스러운 숨 고르기(0.3~0.6초)에는 전환하지 않고,
            // 완전히 발화가 끝난 뒤(0.68초 이상 정적)에만 대기/끄덕임 모션으로 한 번만 부드럽게 전환
            nextSpeaking = false;
            // 산타 스피커 잔향(에코)으로 인한 오인식을 막기 위해 발화 종료 0.72초 이후 + 임계값 13 이상일 때만 끄덕임 반응
            if (now - lastVoiceActiveAt > 720 && childEnergy > 13) {
              lastChildVoiceAt = now;
              nextMotionState = "nodding";
            } else if (now - lastChildVoiceAt < 1000) {
              nextMotionState = "nodding";
            } else {
              nextMotionState = "listening";
            }
          }

          if (nextSpeaking !== prevSpeaking) {
            prevSpeaking = nextSpeaking;
            setSantaSpeaking(nextSpeaking);
          }
          if (nextMotionState !== prevMotionState) {
            const fromState = prevMotionState;
            prevMotionState = nextMotionState;

            const wasIdle = fromState === "listening" || fromState === "nodding";
            const nowTalking = nextMotionState === "talking" || nextMotionState === "laughing";

            if (wasIdle && nowTalking) {
              // 대기/끄덕임 -> 말하기: 현재 고개 각도와 가장 비슷한 말하기 프레임으로 맞춘 뒤 크로스페이드
              const srcVid =
                fromState === "nodding"
                  ? noddingLoopVideoRef.current
                  : listeningLoopVideoRef.current;
              const targetTalkSec = pickMatchedTalkingCue(
                fromState === "nodding" ? "nodding" : "listening",
                srcVid?.currentTime || 0,
                talkingCueIdxRef.current
              );
              talkingCueIdxRef.current += 1;
              seekAndCommitMotion(talkingLoopVideoRef.current, targetTalkSec, nextMotionState);
            } else if (!wasIdle && !nowTalking) {
              // 말하기 -> 대기/끄덕임: 아래층(z-0) 대기 영상을 현재 말하기 포즈와 일치시킨 뒤 페이드아웃
              const talkSec = talkingLoopVideoRef.current?.currentTime || 0;
              const targetListenSec = pickMatchedListeningCue(talkSec);
              if (nextMotionState === "nodding") {
                noddingLoopVideoRef.current?.play().catch(() => {});
              }
              seekAndCommitMotion(listeningLoopVideoRef.current, targetListenSec, nextMotionState);
            } else {
              // 대기 <-> 끄덕임 전환 시 일시정지됐던 목표 레이어를 먼저 재생하고 2프레임 뒤 페이드
              const targetIdleVid =
                nextMotionState === "nodding"
                  ? noddingLoopVideoRef.current
                  : listeningLoopVideoRef.current;
              targetIdleVid?.play().catch(() => {});
              transitionSeq += 1;
              const seq = transitionSeq;
              if (pendingTransitionTimer) {
                clearTimeout(pendingTransitionTimer);
                pendingTransitionTimer = null;
              }
              requestAnimationFrame(() =>
                requestAnimationFrame(() => {
                  if (seq !== transitionSeq) return;
                  setSantaMotionState(nextMotionState);
                })
              );
            }
          }
        };

        syncClonedAudioAndAnalyze();
        audioScanInterval = setInterval(syncClonedAudioAndAnalyze, 60);

        dest.stream.getAudioTracks().forEach((t) => combinedTracks.push(t));
      }

      const finalStream = new MediaStream(combinedTracks);
      const mimeCandidates = [
        "video/mp4",
        "video/webm;codecs=vp9,opus",
        "video/webm;codecs=vp8,opus",
        "video/webm",
      ];
      const supportedMime =
        mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || "";

      const recorder = supportedMime
        ? new MediaRecorder(finalStream, { mimeType: supportedMime })
        : new MediaRecorder(finalStream);

      recordedChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          recordedChunksRef.current.push(ev.data);
        }
      };

      recorder.start(500);
      mediaRecorderRef.current = recorder;
    } catch {
      // 녹화 미지원 환경에서는 통화만 정상 진행
    }

    return () => {
      clearInterval(drawInterval);
      if (audioScanInterval) clearInterval(audioScanInterval);
      if (pendingTransitionTimer) clearTimeout(pendingTransitionTimer);
      if (resumeAudioContext) {
        window.removeEventListener("pointerdown", resumeAudioContext);
        window.removeEventListener("touchstart", resumeAudioContext);
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      cleanupClonedTracks();
      setSpeakerWebAudioReady(false);
      if (audioCtx) {
        audioCtx.close().catch(() => {});
      }
    };
  }, [callPhase]);

  // 백엔드 DataChannel 리포트 수신 핸들러 (아이 화면 알림 없이 부모 비밀 리포트에만 조용히 반영)
  const handleRemoteReport = useCallback((payload: Record<string, unknown>) => {
    if (Array.isArray(payload.detectedGifts) && payload.detectedGifts.length > 0) {
      setDetectedGifts(payload.detectedGifts as string[]);
    }
  }, []);

  // 백엔드 산타 AI의 실제 음성 대사 & 아이 음성 인식 결과를 실시간 자막에 반영
  const handleRemoteTranscript = useCallback(
    (speaker: "santa" | "child", text: string, isFinal = true) => {
      // loop / hybrid 모드에서는 첫 음성 도착 시 즉시 화면 오픈, anam / simli 단독 모드에서는 비디오 트랙 도착 시 오픈
      if (avatarMode === "loop" || avatarMode === "hybrid") {
        setCallPhase((prev) => (prev === "dialing" ? "connected" : prev));
      }

      if (speaker === "child" && !isFinal) {
        setInterimChildText(text);
        return;
      }

      if (speaker === "child") {
        setInterimChildText("");
      } else {
        santaHeardRef.current = true;
      }

      const currentElapsed = latestStateRef.current.elapsedSec;
      setTranscript((prev) => {
        const last = prev[prev.length - 1];
        if (last && last.speaker === speaker && last.text === text) {
          return prev;
        }
        return [
          ...prev,
          {
            id: `${speaker}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            speaker,
            text,
            timestamp: formatTime(currentElapsed),
          },
        ];
      });
      // 통화를 끝낼지는 통화 서버(agent.py의 HangupPlanner)만 판단해 'santa-end-call'로 알려 준다.
    },
    [avatarMode]
  );

  const handleRemoteEndCall = useCallback((agentReason: string) => {
    endCallFnRef.current(
      agentReason === "balance_exhausted" || agentReason === "silence_wrapup"
        ? agentReason
        : "santa_farewell"
    );
  }, []);

  // 선택형 대화 칩 또는 키보드 입력 전송
  const handleSendChildUtterance = (textToSend?: string) => {
    const text = (textToSend ?? childInputText).trim();
    if (!text) return;

    const nowStamp = formatTime(elapsedSec);
    const childTurn: ChatTurn = {
      id: `child-${Date.now()}`,
      speaker: "child",
      text,
      timestamp: nowStamp,
    };

    setTranscript((prev) => [...prev, childTurn]);
    setChildInputText("");

    if (livekitChatSenderRef.current && connDetails && !connDetails.demoMode) {
      livekitChatSenderRef.current(text);
      return;
    }

    // 데모/오프라인 폴백 응답
    let santaReply = "";
    if (text.includes("진짜") || text.includes("가짜")) {
      santaReply =
        "호호호! 방금 루돌프 코가 반짝이는 바람에 북극 전파가 살짝 흔들렸나 보구나! 진짜 산타할아버지란다!";
    } else if (text.includes("선물") || text.includes("받고 싶")) {
      santaReply =
        "허허허, 그렇구나! 산타할아버지가 마법 수첩에 꼭 적어두었단다. 크리스마스이브를 기대하렴!";
    } else {
      santaReply = `호호호! 목소리가 아주 씩씩해서 듣기 좋구나! 산타할아버지와 '${note.mission}' 약속도 꼭 지켜주렴!`;
    }

    setSantaSpeaking(true);
    setSantaMotionState("talking");
    setTimeout(() => {
      setSantaSpeaking(false);
      setSantaMotionState("listening");
    }, 3000);

    setTranscript((prev) => [
      ...prev,
      {
        id: `santa-${Date.now() + 1}`,
        speaker: "santa",
        text: santaReply,
        timestamp: formatTime(elapsedSec + 2),
      },
    ]);
  };

  // 통화 종료 -> 서버 사용량 정산 + 녹화 영상 Blob 생성 및 리포트 저장 후 /report 화면으로 이동
  const handleEndCall = (reason: CallEndReason) => {
    if (callPhase === "ending") return;
    const endedBeforeConnect =
      callPhase !== "connected" || (!conversationStartedSentRef.current && elapsedSec < 3);
    setCallPhase("ending");

    if (callSessionIdRef.current && !sessionSettledRef.current) {
      sessionSettledRef.current = true;
      void sendSessionEvent(
        conversationStartedSentRef.current ? "end" : "failed",
        conversationStartedSentRef.current ? reason : "ended_before_conversation"
      ).finally(() => {
        void refreshCommerceStatus();
      });
    }

    // 연결 완료 전(dialing) 취소한 경우에는 가짜 통화 리포트를 만들지 않고 홈으로 돌아간다
    if (endedBeforeConnect) {
      router.replace("/");
      return;
    }

    const finalChildName = displayName || "우리 아이";
    const childTurns = transcript.filter((t) => t.speaker === "child").length;

    const finalReport = {
      id: `rep-${Date.now()}`,
      createdAt: new Date().toISOString(),
      childName: finalChildName,
      callDurationSec: Math.max(elapsedSec, 1),
      detectedGifts,
      // AI 요약이 없어도 사실만 보이도록, 확인되지 않은 약속·선물은 지어내지 않는다
      conversationSummary: `산타할아버지와 ${Math.floor(elapsedSec / 60)}분 ${elapsedSec % 60}초 동안 통화했어요. 아이가 ${childTurns}번 이야기했고, 나눈 말은 아래 대화 기록에서 볼 수 있어요.`,
      missionPromise: `'${note.mission}' 약속은 대화에서 확인되지 않았어요.`,
      santaComment: `호호호! ${finalChildName}의 반짝이는 목소리를 들으니 북극 마을까지 따뜻해졌답니다. ${isAfterChristmas(new Date()) ? "새해 복 많이 받으렴!" : "메리 크리스마스!"}`,
      aiEnhanced: false,
      transcript,
    };

    setReport(finalReport);
    appendReportToHistory(finalReport);

    let navigated = false;
    const finalizeAndNavigate = () => {
      if (navigated) return;
      navigated = true;
      if (recordedChunksRef.current.length > 0) {
        const mimeType = mediaRecorderRef.current?.mimeType || "video/webm";
        const ext = mimeType.includes("mp4") ? "mp4" : "webm";
        const blob = new Blob(recordedChunksRef.current, { type: mimeType });
        const url = URL.createObjectURL(blob);
        setRecordedVideo(url, ext, activeProfileId);
      }
      // 리포트에서 뒤로가기 눌렀을 때 /call로 되돌아가 새 유료 통화가 자동 시작되지 않도록 replace 사용
      router.replace("/report");
    };

    const recorder = mediaRecorderRef.current;
    if ( recorder && recorder.state !== "inactive") {
      // onstop 이벤트가 지연되거나 누락되어도 1.2초 후 안전하게 리포트로 이동
      const safetyTimer = setTimeout(finalizeAndNavigate, 1200);
      recorder.onstop = () => {
        clearTimeout(safetyTimer);
        finalizeAndNavigate();
      };
      try {
        recorder.stop();
      } catch {
        clearTimeout(safetyTimer);
        finalizeAndNavigate();
      }
    } else {
      setTimeout(finalizeAndNavigate, 350);
    }
  };
  endCallFnRef.current = handleEndCall;

  // 산타가 다른 친구와 통화 중(503 SANTA_BUSY)이면 1초씩 세다가 0이 되면 자동으로 다시 건다
  const isSantaBusy = accessBlock?.code === "SANTA_BUSY";
  useEffect(() => {
    if (!isSantaBusy) return;
    const timer = setInterval(() => setBusyRetryIn((sec) => Math.max(0, sec - 1)), 1000);
    return () => clearInterval(timer);
  }, [isSantaBusy]);
  useEffect(() => {
    if (isSantaBusy && busyRetryIn === 0) fetchConnectionToken();
  }, [isSantaBusy, busyRetryIn, fetchConnectionToken]);

  const quickChips = [
    displayName ? `안녕 산타할아버지! 저 ${displayName}예요!` : "안녕하세요 산타할아버지!",
    "크리스마스 선물 받고 싶어요!",
    "올해 착한 일 많이 했어요!",
    "산타할아버지 진짜 있어요?",
  ];

  // 이용권 시간 부족(402)·비로그인 로그인 안내(402) 또는 동시 통화 중(409): 아이에게 결제 압박을 주지 않고 부드럽게 보호자에게 안내
  if (accessBlock) {
    const needsLogin = accessBlock.code === "LOGIN_REQUIRED_FOR_CALL";
    const isBalanceShort = accessBlock.code === "INSUFFICIENT_BALANCE" || needsLogin;
    const isBusy = accessBlock.code === "SANTA_BUSY";
    const isNoAnswer = accessBlock.code === "SANTA_NO_ANSWER";
    return (
      <div className="relative flex-1 w-full h-full bg-[#0A1120] text-[#F7F2E7] overflow-hidden flex flex-col items-center justify-center px-7 text-center select-none">
        <div className="pointer-events-none absolute top-1/3 w-72 h-72 rounded-full bg-[#DFBC68]/12 blur-[90px]" />
        <div className="relative z-10 max-w-[330px] space-y-5">
          <div className="mx-auto w-24 h-24 rounded-full p-[2px] bg-gradient-to-b from-[#F2DA9A] via-[#C69E45] to-[#77581A] shadow-xl">
            <img
              src="/images/santa-portal-portrait.webp?v=2"
              alt="산타할아버지"
              className="w-full h-full rounded-full object-cover"
            />
          </div>
          <div className="space-y-2">
            <h1 className="font-story text-xl font-bold text-[#F7F2E7] leading-snug">
              {isBusy
                ? "산타할아버지가 다른 친구와 통화 중이에요"
                : isNoAnswer
                ? "산타할아버지가 전화벨 소리를 못 들었나 봐요"
                : isBalanceShort
                ? "산타할아버지가 잠시 루돌프를 돌보고 있어요"
                : "이미 산타와 연결된 통화가 있어요"}
            </h1>
            <p className="text-xs text-[#C9C1B0] leading-relaxed">
              {isBusy
                ? busyRetryIn > 0
                  ? `조금만 기다리면 차례가 와요. ${busyRetryIn}초 뒤에 다시 걸어 볼게요.`
                  : "산타할아버지께 다시 전화를 걸고 있어요."
                : isNoAnswer
                ? "잠시 후 다시 걸어 볼까요? 통화 시간은 줄어들지 않았어요."
                : needsLogin
                ? "보호자님께 화면을 보여주세요. 보호자님이 로그인하고 이용권을 준비하면 산타와 통화할 수 있어요."
                : isBalanceShort
                ? "잠시 후 다시 만나기 위해 보호자님께 화면을 보여주세요."
                : accessBlock.message}
            </p>
          </div>
          <div className="space-y-2.5 pt-2">
            {isBalanceShort ? (
              <button
                type="button"
                onClick={() => {
                  if (parentUnlocked) {
                    router.push(needsLogin ? "/login?next=%2Fstore" : "/store");
                  } else {
                    setShowStoreGate(true);
                  }
                }}
                className="w-full h-12 rounded-full bg-[#DFBC68] hover:bg-[#e8ca7e] text-[#0E1628] font-semibold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>{needsLogin ? "보호자 로그인하기" : "보호자 이용권 확인하기"}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={fetchConnectionToken}
                className="w-full h-12 rounded-full bg-[#DFBC68] hover:bg-[#e8ca7e] text-[#0E1628] font-semibold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{isBusy ? "지금 다시 걸기" : isNoAnswer ? "다시 걸기" : "다시 연결 확인하기"}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => router.push("/")}
              className="w-full h-11 rounded-full bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 text-xs font-medium text-[#C9C1B0] transition cursor-pointer"
            >
              홈으로 돌아가기
            </button>
          </div>
        </div>

        <ParentGateModal
          open={showStoreGate}
          onClose={() => setShowStoreGate(false)}
          onVerified={() => {
            unlockParentGate();
            setShowStoreGate(false);
            router.push(needsLogin ? "/login?next=%2Fstore" : "/store");
          }}
        />
      </div>
    );
  }

  // 예약 대기 & 수신 전화 화면: 아이가 '받기'를 누르기 전까지 LiveKit 접속·카메라를 시작하지 않음
  if (callPhase === "waiting" || callPhase === "ringing") {
    const isRinging = callPhase === "ringing";
    // 1분 넘게 기다리는 예약(이브 예약 전화)은 울릴 시각과 남은 시간을 보여 준다
    const isLongWait = !isRinging && incomingRemainSec > 60;
    return (
      <div className="relative flex-1 w-full h-full bg-[#0A0F1D] text-[#F9F6F0] overflow-hidden flex flex-col items-center justify-between px-6 pt-20 pb-12 select-none">
        <div className="pointer-events-none absolute top-1/3 w-80 h-80 rounded-full bg-[#9E1B20]/18 blur-[95px]" />

        <div className="relative flex flex-col items-center text-center">
          <p className="text-xs font-medium tracking-widest uppercase text-[#D4AF37] mb-2">
            {isRinging ? "North Pole Video Call" : "North Pole Standby"}
          </p>
          <h1 className="text-2xl font-bold text-[#F9F6F0] tracking-tight drop-shadow-md">
            {isRinging ? "산타할아버지" : "산타할아버지가 곧 전화해요"}
          </h1>
          <p className="text-sm text-[#F9F6F0]/75 mt-1 font-normal">
            {isRinging
              ? "북극 산타 마을에서 영상통화가 걸려왔어요"
              : isLongWait
              ? `${new Date(incomingAtMsRef.current).toLocaleTimeString("ko-KR", {
                  hour: "numeric",
                  minute: "2-digit",
                })}에 전화가 와요`
              : "휴대폰을 아이에게 건네주세요"}
          </p>
          {isLongWait && (
            <p className="text-xs text-[#D4AF37] mt-2 tabular-nums">
              {formatWaitRemain(incomingRemainSec)} 남았어요
            </p>
          )}

          <div className="relative flex items-center justify-center mt-12">
            {isRinging && (
              <div
                className="absolute w-56 h-56 rounded-full border border-[#D4AF37]/25 animate-ping"
                style={{ animationDuration: "1.6s" }}
              />
            )}
            <div className="absolute w-44 h-44 rounded-full border border-[#D4AF37]/35" />
            <div
              className={`relative w-36 h-36 rounded-full bg-[#111827] border-2 border-[#D4AF37]/75 shadow-[0_24px_60px_rgba(0,0,0,0.7)] overflow-hidden transition-opacity duration-500 ${
                isRinging ? "opacity-100" : "opacity-60 animate-pulse"
              }`}
            >
              <img
                src="/images/santa-portal-portrait.webp"
                alt="산타할아버지"
                className="w-full h-full object-cover"
              />
            </div>
          </div>

          {isRinging && (
            <button
              type="button"
              onClick={() => setRingMuted((m) => !m)}
              className="mt-12 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 text-xs text-[#F9F6F0]/75 transition"
            >
              {ringMuted ? (
                <VolumeX className="w-3.5 h-3.5 text-[#F9F6F0]/50" />
              ) : (
                <Volume2 className="w-3.5 h-3.5 text-[#D4AF37]" />
              )}
              <span>{ringMuted ? "벨소리 꺼짐" : "벨소리 켜짐"}</span>
            </button>
          )}
        </div>

        {isRinging ? (
          <div className="relative w-full max-w-[300px] flex items-start justify-between">
            <button
              type="button"
              onClick={() => router.push("/")}
              className="flex flex-col items-center gap-2 cursor-pointer"
            >
              <span className="w-[68px] h-[68px] rounded-full bg-[#C2272D] shadow-[0_10px_28px_rgba(194,39,45,0.45)] flex items-center justify-center active:scale-95 transition">
                <PhoneOff className="w-7 h-7 text-white" />
              </span>
              <span className="text-xs text-[#F9F6F0]/80">거절</span>
            </button>
            <button
              type="button"
              onClick={() => setCallPhase("dialing")}
              className="flex flex-col items-center gap-2 cursor-pointer"
            >
              <span className="w-[68px] h-[68px] rounded-full bg-emerald-500 shadow-[0_10px_28px_rgba(16,185,129,0.45)] flex items-center justify-center animate-bounce active:scale-95 transition">
                <Video className="w-7 h-7 text-white fill-current" />
              </span>
              <span className="text-xs text-[#F9F6F0]/80">받기</span>
            </button>
          </div>
        ) : (
          <div className="relative flex flex-col items-center gap-3">
            {isLongWait && (
              <p className="max-w-[280px] text-center text-[11px] leading-relaxed text-[#F9F6F0]/60">
                화면이 꺼지거나 다른 앱으로 넘어가면 벨이 울리지 않아요.
                <br />
                충전기에 꽂고 이 화면을 켜 둔 채로 두세요.
              </p>
            )}
            <button
              type="button"
              onClick={() => router.push("/")}
              className="px-5 py-2.5 rounded-full bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 text-xs text-[#F9F6F0]/75 transition cursor-pointer"
            >
              예약 취소
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      ref={stageContainerRef}
      className={`relative flex-1 w-full h-full bg-[#0A0F1D] text-[#F9F6F0] overflow-hidden flex flex-col justify-between select-none transition-opacity duration-500 ${
        callPhase === "ending" ? "opacity-0" : "opacity-100"
      }`}
    >
      {/* LiveKit WebRTC 세션 (video 트랙 함께 활성화하여 모바일 수화기 대신 하단 스피커폰 라우팅 강제) */}
      {connDetails && !connDetails.demoMode && (
        <LiveKitRoom
          serverUrl={connDetails.serverUrl}
          token={connDetails.participantToken}
          connect={true}
          audio={
            micEnabled && micPermissionState !== "denied"
              ? {
                  echoCancellation: true,
                  noiseSuppression: true,
                  autoGainControl: true,
                }
              : false
          }
          video={
            camEnabled
              ? {
                  facingMode: "user",
                  resolution: { width: 320, height: 420, frameRate: 15 },
                }
              : false
          }
          onMediaDeviceFailure={handleMediaDeviceFailure}
          className="absolute inset-0 w-full h-full z-10 pointer-events-none"
        >
          {/* WebAudio 스피커폰 증폭기가 구동 중일 때는 volume=0으로 중복 위상 간섭만 막고 서버 오디오 패킷 수신은 100% 유지 */}
          <RoomAudioRenderer volume={speakerWebAudioReady ? 0 : 1} />
          <LiveKitActiveStage
            onAvatarReady={setHasRemoteAvatarVideo}
            onRemoteReport={handleRemoteReport}
            onRemoteTranscript={handleRemoteTranscript}
            onRemoteEndCall={handleRemoteEndCall}
            onProvideChatSender={handleProvideChatSender}
            onLocalMicTrack={handleLocalMicTrack}
            onLocalCamTrack={handleLocalCamTrack}
            onRemoteAudioTracks={handleRemoteAudioTracks}
            onAudioPlaybackBlocked={setAudioPlaybackBlocked}
            onProvideAudioUnlocker={handleProvideAudioUnlocker}
            onConnectionStateChange={setIsReconnecting}
            micEnabled={micEnabled && micPermissionState !== "denied"}
            camEnabled={camEnabled}
          />
        </LiveKitRoom>
      )}

      {/* ============================================================
          실시간 음성 파형 반응형 4종 멀티 모션 산타 스테이지 ($0/분, 무제한 통화 지원)
          1) listening: 평상시 미소 지으며 눈 깜빡임 (/videos/santa-listening.mp4)
          2) nodding: 아이가 말할 때 고개를 끄덕이며 맞장구 (/videos/santa-nodding.mp4)
          3) talking: 일반 대화 발화 + 음절 에너지 비례 속도 제어 (/videos/santa-talking.mp4)
          4) laughing: "호호호!" 큰 웃음 및 강조 발화 (/videos/santa-laughing.mp4)
      ============================================================ */}
      <div
        className={`pointer-events-none absolute inset-0 overflow-hidden transition-opacity duration-500 ${
          callPhase === "connected" && (avatarMode === "loop" || !hasRemoteAvatarVideo)
            ? "opacity-100 z-10"
            : "opacity-0 z-0"
        }`}
      >
        <video
          ref={listeningLoopVideoRef}
          src="/videos/santa-listening.mp4"
          poster="/images/santa-live-stage.webp"
          autoPlay
          loop
          muted
          playsInline
          preload="auto"
          className="absolute inset-0 z-0 w-full h-full object-cover opacity-100"
        />
        <video
          ref={noddingLoopVideoRef}
          src="/videos/santa-nodding.mp4"
          poster="/images/santa-live-stage.webp"
          loop
          muted
          playsInline
          preload="auto"
          className={`absolute inset-0 z-[1] w-full h-full object-cover will-change-[opacity] transition-opacity ease-in-out ${
            santaMotionState === "nodding"
              ? "opacity-100 duration-[320ms]"
              : santaMotionState === "talking" || santaMotionState === "laughing"
              ? "opacity-0 duration-150 delay-[340ms]"
              : "opacity-0 duration-[320ms]"
          }`}
        />
        <video
          ref={talkingLoopVideoRef}
          src="/videos/santa-talking-extended.mp4"
          poster="/images/santa-live-stage.webp"
          loop
          muted
          playsInline
          preload="auto"
          className={`absolute inset-0 z-[2] w-full h-full object-cover will-change-[opacity] transition-opacity duration-[320ms] ease-in-out ${
            santaMotionState === "talking" || santaMotionState === "laughing"
              ? "opacity-100"
              : "opacity-0"
          }`}
        />
      </div>

      {/* 상단/하단 은은한 비네팅 */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-[#0A0F1D]/75 to-transparent z-10" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-56 bg-gradient-to-t from-[#0A0F1D]/95 via-[#0A0F1D]/60 to-transparent z-10" />

      {/* ============================================================
          발신 대기 오버레이 (callPhase === "dialing" 일 때만 표시)
          통화가 연결(connected)되면 모든 모드(대안 B 포함)에서 즉시 사라져 산타 얼굴을 가리지 않음
      ============================================================ */}
      <div
        className={`absolute inset-0 flex flex-col items-center justify-center px-6 transition-opacity duration-500 ${
          callPhase === "dialing"
            ? "opacity-100 z-10"
            : "opacity-0 pointer-events-none z-0"
        }`}
      >
        <div className="pointer-events-none absolute w-80 h-80 rounded-full bg-[#9E1B20]/18 blur-[95px]" />

        <div className="relative flex flex-col items-center text-center -mt-12">
          <p className="text-xs font-medium tracking-widest uppercase text-[#D4AF37] mb-2">
            North Pole Connecting
          </p>
          <h1 className="text-2xl font-bold text-[#F9F6F0] tracking-tight drop-shadow-md">
            산타할아버지
          </h1>
          <p className="text-sm text-[#F9F6F0]/75 mt-1 font-normal">
            북극 산타 마을로 연결 중...
          </p>

          <div className="relative flex items-center justify-center mt-10 mb-6">
            <div
              className="absolute w-56 h-56 rounded-full border border-[#D4AF37]/20 scale-110 opacity-100 animate-ping"
              style={{ animationDuration: "2.4s" }}
            />
            <div className="absolute w-44 h-44 rounded-full border border-[#D4AF37]/35" />

            <div className="relative w-36 h-36 rounded-full bg-[#111827] border-2 border-[#D4AF37]/75 shadow-[0_24px_60px_rgba(0,0,0,0.7)] overflow-hidden flex flex-col items-center justify-center">
              <img
                src="/images/santa-portal-portrait.webp"
                alt="산타할아버지"
                className="w-full h-full object-cover"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => setRingMuted((m) => !m)}
            className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 text-xs text-[#F9F6F0]/75 transition"
          >
            {ringMuted ? (
              <VolumeX className="w-3.5 h-3.5 text-[#F9F6F0]/50" />
            ) : (
              <Volume2 className="w-3.5 h-3.5 text-[#D4AF37]" />
            )}
            <span>{ringMuted ? "연결음 꺼짐" : "연결음 켜짐"}</span>
          </button>
        </div>
      </div>

      {/* ============================================================
          상단 HUD: 최소한의 통화 상태 배지 & 전면 카메라 PIP
          (REC, 모델명, 선물 감지, 스피커폰 배지는 아이 몰입을 위해 숨김)
      ============================================================ */}
      <header className="relative z-20 px-6 pt-6 space-y-2.5">
        <div className="flex items-start justify-between">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#111827]/70 backdrop-blur-md border border-white/10">
            <span
              className={`w-2 h-2 rounded-full ${
                callPhase === "connected"
                  ? "bg-emerald-400 animate-pulse"
                  : "bg-[#D4AF37] animate-ping"
              }`}
            />
            <span className="text-xs font-medium text-[#F9F6F0]">
              {callPhase === "dialing" ? "연결 중" : "산타할아버지"}
            </span>
            {callPhase === "connected" && (
              <span className="text-xs font-mono text-[#D4AF37] pl-0.5">
                {formatTime(elapsedSec)}
              </span>
            )}
            {callPhase === "connected" && remainingSeconds !== null && (
              <span className="inline-flex items-center gap-1 pl-1.5 ml-0.5 border-l border-white/15 text-[11px] font-mono text-[#C9C1B0]">
                <Clock className="w-3 h-3 text-[#DFBC68]" />
                <span>{formatTime(remainingSeconds)}</span>
              </span>
            )}
          </div>

          {/* 우측 상단 우리 아이 전면 카메라 PIP */}
          <ChildFrontCameraPip
            videoEnabled={camEnabled}
            childName={displayName || "나"}
            videoRef={childPipVideoRef}
            externalVideoTrack={localCamTrack}
            onPermissionDenied={handleCamPermissionDenied}
          />
        </div>

        {/* 잔여 시간 60초 / 30초 전 부드러운 안내 */}
        {timeWarningBanner && callPhase === "connected" && (
          <div className="px-3.5 py-2 rounded-2xl bg-[#111827]/90 backdrop-blur-md border border-[#DFBC68]/45 text-xs font-medium text-[#F2DA9A] text-center shadow-lg">
            {timeWarningBanner}
          </div>
        )}

        {/* 네트워크 재연결 중 안내 */}
        {isReconnecting && callPhase === "connected" && (
          <div className="flex items-center justify-center gap-2 px-3.5 py-2 rounded-2xl bg-[#111827]/92 border border-amber-400/40 text-xs text-amber-200 shadow-lg">
            <WifiOff className="w-3.5 h-3.5 shrink-0" />
            <span>북극 전파를 다시 연결하고 있어요...</span>
          </div>
        )}

        {/* 모바일 브라우저 자동재생 정책으로 원격 스피커 오디오가 잠겼을 때 원터치 해제 배너 */}
        {audioPlaybackBlocked && callPhase === "connected" && (
          <button
            type="button"
            onClick={() => unlockRoomAudioRef.current?.()}
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl bg-[#D4AF37] text-[#0A0F1D] text-xs font-bold shadow-lg animate-pulse"
          >
            <Volume2 className="w-4 h-4 shrink-0" />
            <span>터치하여 산타할아버지 목소리 켜기</span>
          </button>
        )}

        {/* 마이크 권한 거부 안내 배너 */}
        {micPermissionState === "denied" && (
          <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-[#111827]/95 border border-[#D4AF37]/40 text-xs text-[#F9F6F0]/90 shadow-lg">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-[#D4AF37] shrink-0" />
              <span>마이크 권한이 꺼져 있어 대화 칩으로 말할 수 있어요.</span>
            </div>
            <button
              type="button"
              onClick={requestMicPermission}
              className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-semibold text-[#D4AF37] shrink-0"
            >
              재시도
            </button>
          </div>
        )}

        {/* 카메라 권한 거부 토스트 */}
        {camPermissionWarning && (
          <div className="px-3.5 py-2 rounded-xl bg-[#111827]/95 border border-white/15 text-xs text-[#F9F6F0]/80">
            카메라 접근 권한이 허용되지 않아 음성 통화로 계속 진행합니다.
          </div>
        )}

        {/* 네트워크/연결 오류 시 재시도 배너 */}
        {connectionError && (
          <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-[#9E1B20]/90 border border-white/20 text-xs text-[#F9F6F0]">
            <span>{connectionError}</span>
            <button
              type="button"
              onClick={fetchConnectionToken}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-[11px] font-semibold shrink-0"
            >
              <RefreshCw className="w-3 h-3" />
              <span>재연결</span>
            </button>
          </div>
        )}
      </header>

      {/* ============================================================
          하단 영역: 최소한의 통화 컨트롤 독 (대화 칩 열었을 때만 자막·입력 표시)
      ============================================================ */}
      <footer className="relative z-20 mt-auto px-6 pb-8 pt-3 space-y-3">
        {/* '대화 칩' 버튼을 누를 때만 열리는 실시간 대화 내용 & 텍스트 입력 서랍 */}
        {callPhase === "connected" && showPromptSheet && (
          <div className="p-3.5 rounded-2xl bg-[#111827]/92 backdrop-blur-md border border-white/10 space-y-2.5">
            <div className="px-3 py-2.5 rounded-xl bg-white/[0.04] border border-white/[0.07] space-y-1.5">
              <p className="text-xs text-[#F9F6F0]/90 leading-relaxed font-medium break-keep">
                &ldquo;{latestSantaMessage}&rdquo;
              </p>
              {interimChildText ? (
                <p className="text-[11px] text-emerald-300 truncate pt-1 border-t border-white/[0.08]">
                  인식 중: &ldquo;{interimChildText}&rdquo;
                </p>
              ) : (
                latestTurn?.speaker === "child" && (
                  <p className="text-[11px] text-[#D4AF37] truncate pt-1 border-t border-white/[0.08]">
                    나: &ldquo;{latestTurn.text}&rdquo;
                  </p>
                )
              )}
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {quickChips.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => handleSendChildUtterance(chip)}
                  className="text-xs px-3 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-[#F9F6F0]/90 border border-white/10 shrink-0 transition"
                >
                  {chip}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendChildUtterance();
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={childInputText}
                onChange={(e) => setChildInputText(e.target.value)}
                placeholder="산타에게 전할 말을 입력하세요"
                className="flex-1 h-10 px-3.5 rounded-xl bg-[#0A0F1D] border border-white/10 text-xs text-[#F9F6F0] placeholder-[#F9F6F0]/35 focus:outline-none focus:border-[#D4AF37]"
              />
              <button
                type="submit"
                aria-label="전송"
                className="h-10 px-3.5 rounded-xl bg-[#D4AF37] hover:bg-[#e0bc42] text-[#0A0F1D] font-semibold text-xs flex items-center gap-1 shrink-0 transition"
              >
                <Send className="w-3.5 h-3.5" />
                <span>전송</span>
              </button>
            </form>
          </div>
        )}

        {/* Apple FaceTime / iOS 통화 스타일 하단 원형 컨트롤 바 */}
        <div className="flex items-center justify-around pt-1">
          {/* 1. 음소거 토글 */}
          <div className="flex flex-col items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                if (micPermissionState === "denied") {
                  requestMicPermission();
                  return;
                }
                setMicEnabled((v) => !v);
              }}
              aria-label="음소거 토글"
              className={`w-14 h-14 rounded-full flex items-center justify-center transition active:scale-95 ${
                !micEnabled || micPermissionState === "denied"
                  ? "bg-[#F9F6F0] text-[#0A0F1D]"
                  : "bg-white/[0.08] hover:bg-white/[0.14] text-[#F9F6F0] border border-white/15"
              }`}
            >
              {!micEnabled || micPermissionState === "denied" ? (
                <MicOff className="w-5 h-5" />
              ) : (
                <Mic className="w-5 h-5" />
              )}
            </button>
            <span className="text-[11px] text-[#F9F6F0]/65 font-medium">
              {!micEnabled || micPermissionState === "denied" ? "음소거됨" : "음소거"}
            </span>
          </div>

          {/* 2. 카메라 PIP 토글 */}
          <div className="flex flex-col items-center gap-1.5">
            <button
              type="button"
              onClick={() => setCamEnabled((v) => !v)}
              aria-label="카메라 토글"
              className={`w-14 h-14 rounded-full flex items-center justify-center transition active:scale-95 ${
                camEnabled
                  ? "bg-[#F9F6F0] text-[#0A0F1D]"
                  : "bg-white/[0.08] hover:bg-white/[0.14] text-[#F9F6F0] border border-white/15"
              }`}
            >
              {camEnabled ? (
                <Video className="w-5 h-5" />
              ) : (
                <VideoOff className="w-5 h-5" />
              )}
            </button>
            <span className="text-[11px] text-[#F9F6F0]/65 font-medium">
              {camEnabled ? "카메라 켜짐" : "카메라"}
            </span>
          </div>

          {/* 3. 대화 칩 / 텍스트 입력 토글 */}
          <div className="flex flex-col items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowPromptSheet((v) => !v)}
              aria-label="대화 칩 열기"
              className={`w-14 h-14 rounded-full flex items-center justify-center transition active:scale-95 ${
                showPromptSheet
                  ? "bg-[#D4AF37] text-[#0A0F1D]"
                  : "bg-white/[0.08] hover:bg-white/[0.14] text-[#F9F6F0] border border-white/15"
              }`}
            >
              <MessageSquare className="w-5 h-5" />
            </button>
            <span className="text-[11px] text-[#F9F6F0]/65 font-medium">
              대화 칩
            </span>
          </div>

          {/* 4. 통화 종료 버튼 (딥 레드 강조) */}
          <div className="flex flex-col items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleEndCall("user_hangup")}
              aria-label="통화 종료"
              className="w-16 h-16 rounded-full bg-[#9E1B20] hover:bg-[#B22026] text-[#F9F6F0] shadow-[0_10px_28px_rgba(158,27,32,0.55)] border border-white/15 flex items-center justify-center transition active:scale-95"
            >
              <PhoneOff className="w-6 h-6" />
            </button>
            <span className="text-[11px] text-[#F9F6F0]/80 font-semibold">
              종료
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
