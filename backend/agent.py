# 실시간 WebRTC(LiveKit) 기반 AI 산타할아버지 음성·아바타 에이전트 서버
"""
Santa Live Call MVP — Real-time AI Santa Claus Agent (LiveKit Agents 1.x)

- STT: Deepgram (`livekit-plugins-deepgram`, Korean optimized)
- LLM: Google Gemini (`livekit-plugins-google`, `gemini-2.5-flash`)
- TTS: ElevenLabs (`livekit-plugins-elevenlabs`, `eleven_flash_v2_5`)
- Avatar Factory (`AVATAR_PROVIDER` = "anam" | "lemonslice" | "heygen"):
    - Default: `livekit-plugins-anam` (Anam AI real-time persona avatar)
    - Option 1: `livekit-plugins-lemonslice`
    - Option 2: `livekit-plugins-liveavatar` (HeyGen LiveAvatar Lite mode)
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import threading
import time
from dataclasses import asdict, dataclass, field
from datetime import date, datetime, timedelta, timezone
from typing import Any, Awaitable, Callable, Optional

from dotenv import load_dotenv

# OpenTelemetry 백그라운드 SSL 재시도 스팸 및 GIL 경합으로 인한 오디오 지연 차단
os.environ.setdefault("OTEL_SDK_DISABLED", "true")
os.environ.setdefault("OTEL_TRACES_EXPORTER", "none")
os.environ.setdefault("OTEL_METRICS_EXPORTER", "none")
os.environ.setdefault("OTEL_LOGS_EXPORTER", "none")

_CA_BUNDLE_LOCK = threading.Lock()
_CA_BUNDLE_CONFIGURED = False


# Windows / 사내 네트워크 환경에서 Python 및 Rust(livekit-rtc) 엔진 모두 OS 루트 인증서를 신뢰하도록 설정
# (Linux/Docker 클라우드 환경에서는 표준 시스템 CA를 그대로 사용한다)
def _configure_windows_ca_bundle() -> None:
    global _CA_BUNDLE_CONFIGURED
    if os.name != "nt" or _CA_BUNDLE_CONFIGURED:
        return
    with _CA_BUNDLE_LOCK:
        if _CA_BUNDLE_CONFIGURED:
            return
        try:
            import base64
            import ssl
            import certifi

            bundle_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "combined_cacert.pem")
            if not os.path.exists(bundle_path):
                seen_certs: set[bytes] = set()
                pem_certs: list[str] = []
                for store_name in ("ROOT", "CA"):
                    for cert, encoding, _ in ssl.enum_certificates(store_name):
                        if encoding == "x509_asn" and cert not in seen_certs:
                            seen_certs.add(cert)
                            b64 = base64.encodebytes(cert).decode("ascii")
                            pem_certs.append(
                                f"-----BEGIN CERTIFICATE-----\n{b64}-----END CERTIFICATE-----\n"
                            )
                with open(certifi.where(), "r", encoding="utf-8") as f:
                    base_pem = f.read()
                with open(bundle_path, "w", encoding="utf-8") as f:
                    f.write(base_pem + "\n" + "\n".join(pem_certs))

            os.environ["SSL_CERT_FILE"] = bundle_path
            os.environ["REQUESTS_CA_BUNDLE"] = bundle_path

            # Python 3.14 OpenSSL VERIFY_X509_STRICT 플래그가 사내 루트 인증서의 Missing Authority Key Identifier를
            # 거부하지 않도록 기본 SSLContext 생성 시 VERIFY_X509_STRICT 플래그를 해제하고,
            # 프로세스 시작 시 1회만 인증서 번들을 파싱하여 스레드 경합 및 이벤트 루프 블로킹을 완전히 제거합니다.
            _orig_create_default_context = ssl.create_default_context
            _shared_server_auth_ctx = _orig_create_default_context(
                ssl.Purpose.SERVER_AUTH, cafile=bundle_path
            )
            if hasattr(ssl, "VERIFY_X509_STRICT"):
                _shared_server_auth_ctx.verify_flags &= ~ssl.VERIFY_X509_STRICT

            def _relaxed_create_default_context(
                purpose: Any = ssl.Purpose.SERVER_AUTH,
                *,
                cafile: Any = None,
                capath: Any = None,
                cadata: Any = None,
            ) -> ssl.SSLContext:
                if purpose == ssl.Purpose.SERVER_AUTH and capath is None and cadata is None:
                    return _shared_server_auth_ctx
                ctx = _orig_create_default_context(
                    purpose, cafile=cafile or bundle_path, capath=capath, cadata=cadata
                )
                if hasattr(ssl, "VERIFY_X509_STRICT"):
                    ctx.verify_flags &= ~ssl.VERIFY_X509_STRICT
                return ctx

            ssl.create_default_context = _relaxed_create_default_context  # type: ignore

            # livekit.agents 서브프로세스가 agent.py import 이전에 preload한 aiohttp의 캐시된 SSLContext도 함께 갱신하여
            # Anam 등 자체 aiohttp.ClientSession()을 사용하는 플러그인의 SSL 인증서 오류(Missing Authority Key Identifier)를 방지합니다.
            try:
                import aiohttp.connector

                aiohttp.connector._SSL_CONTEXT_VERIFIED = _shared_server_auth_ctx  # type: ignore[attr-defined]
            except Exception:
                pass
            _CA_BUNDLE_CONFIGURED = True
        except Exception:
            pass


_configure_windows_ca_bundle()

from livekit import rtc
from livekit.agents import (
    APIConnectOptions,
    Agent,
    AgentSession,
    AutoSubscribe,
    JobContext,
    JobProcess,
    RunContext,
    StopResponse,
    WorkerOptions,
    cli,
    function_tool,
)

# Windows livekit-rtc(1.2.x) 멀티스레드 환경에서 첫 AudioResampler(soxr) FFI 초기화 경합 데드락 방지:
# 1) 메인 스레드에서 FfiClient 및 soxr 테이블을 1회 안전하게 사전 초기화하고,
# 2) AudioResampler.__init__ 진입을 Lock으로 직렬화해 동시 생성 경합을 원천 차단합니다.
_AUDIO_RESAMPLER_INIT_LOCK = threading.Lock()
_ORIG_AUDIO_RESAMPLER_INIT = rtc.AudioResampler.__init__


def _serialized_audio_resampler_init(self: Any, *args: Any, **kwargs: Any) -> None:
    with _AUDIO_RESAMPLER_INIT_LOCK:
        _ORIG_AUDIO_RESAMPLER_INIT(self, *args, **kwargs)


rtc.AudioResampler.__init__ = _serialized_audio_resampler_init  # type: ignore[method-assign]
try:
    from livekit.agents.voice.io import _AudioSinkProxy
except ImportError:
    _AudioSinkProxy = None  # type: ignore
# 주의: LiveKit 플러그인들은 반드시 메인 스레드(파일 최상단)에서 import 해야 워커에 정상 등록됩니다!
from livekit.plugins import anam, deepgram, elevenlabs, google, lemonslice, liveavatar, openai, silero, simli

load_dotenv()

logger = logging.getLogger("santa-live-agent")
logger.setLevel(logging.INFO)


# =====================================================================
# 1. 부모의 '비밀 산타 노트' 데이터 모델 & 파서
# =====================================================================
@dataclass
class SecretSantaNote:
    childName: str = "착한 어린이"
    childAge: str = "6"
    praise: str = "올해도 밥도 잘 먹고 부모님 말씀을 잘 들은 점"
    mission: str = "밤에 일찍 자고 양치질을 깨끗이 하기"
    giftHint: str = "특별한 크리스마스 선물"
    avatarProvider: str = ""
    previousCallCount: int = 0
    lastPromise: str = ""
    lastGifts: str = ""
    nextCallHook: str = ""
    stampsCollected: int = 0
    maxDurationSec: int = 0

    @classmethod
    def from_raw(cls, raw_metadata: Optional[str], attributes: Optional[dict[str, str]] = None) -> "SecretSantaNote":
        """Room/Participant metadata(JSON) 또는 Participant attributes에서 부모 설정값을 안전하게 추출합니다."""
        def _clean(val: Any, fallback: str, max_len: int) -> str:
            text = re.sub(r"[\r\n\t\x00-\x1f\x7f]+", " ", str(val or "")).strip()[:max_len]
            return text or fallback

        data: dict[str, Any] = {}
        if raw_metadata:
            try:
                parsed = json.loads(raw_metadata)
                if isinstance(parsed, dict):
                    data.update(parsed)
                    prev_mem = parsed.get("previousMemory")
                    if isinstance(prev_mem, dict):
                        data["previousCallCount"] = prev_mem.get("callCount", 0)
                        data["lastPromise"] = prev_mem.get("lastPromise", "")
                        last_gifts_list = prev_mem.get("lastGifts")
                        if isinstance(last_gifts_list, list):
                            data["lastGifts"] = ", ".join(str(g) for g in last_gifts_list[:5])
                        data["nextCallHook"] = prev_mem.get("nextCallHook", "")
                        data["stampsCollected"] = prev_mem.get("stampsCollected", 0)
            except json.JSONDecodeError:
                logger.warning("Failed to parse JSON metadata; falling back to attributes/defaults.")

        if attributes:
            for key in (
                "childName",
                "childAge",
                "praise",
                "mission",
                "giftHint",
                "avatarProvider",
                "previousCallCount",
                "lastPromise",
                "lastGifts",
                "nextCallHook",
                "stampsCollected",
                "maxDurationSec",
            ):
                if attributes.get(key):
                    data[key] = attributes[key]

        try:
            prev_count = max(0, min(999, int(data.get("previousCallCount") or 0)))
        except (TypeError, ValueError):
            prev_count = 0

        try:
            stamps_num = max(0, min(99, int(data.get("stampsCollected") or 0)))
        except (TypeError, ValueError):
            stamps_num = 0

        try:
            age_num = int(str(data.get("childAge") or cls.childAge).strip())
            safe_age = str(age_num) if 0 <= age_num <= 15 else cls.childAge
        except (TypeError, ValueError):
            safe_age = cls.childAge

        try:
            max_dur = max(0, min(7200, int(data.get("maxDurationSec") or 0)))
        except (TypeError, ValueError):
            max_dur = 0

        raw_avatar = str(data.get("avatarProvider") or "").strip().lower()
        safe_avatar = raw_avatar if raw_avatar in ("anam", "simli", "hybrid", "loop") else ""

        return cls(
            childName=_clean(data.get("childName"), cls.childName, 30),
            childAge=safe_age,
            praise=_clean(data.get("praise"), cls.praise, 150),
            mission=_clean(data.get("mission"), cls.mission, 150),
            giftHint=_clean(data.get("giftHint"), cls.giftHint, 120),
            avatarProvider=safe_avatar,
            previousCallCount=prev_count,
            lastPromise=_clean(data.get("lastPromise"), "", 150),
            lastGifts=_clean(data.get("lastGifts"), "", 150),
            nextCallHook=_clean(data.get("nextCallHook"), "", 160),
            stampsCollected=stamps_num,
            maxDurationSec=max_dur,
        )


@dataclass
class SantaReportPayload:
    childName: str
    detectedGifts: list[str] = field(default_factory=list)
    conversationSummary: str = ""
    missionPromise: str = ""
    santaComment: str = ""


# =====================================================================
# 2. 동적 산타 시스템 프롬프트 생성기 (동심 파괴 방지 & 가드레일 반영)
# =====================================================================
KST = timezone(timedelta(hours=9))


def is_after_christmas(now: datetime) -> bool:
    """크리스마스가 막 지난 시기(12/26~1/31)인지 (한국 시간 기준)"""
    return (now.month == 12 and now.day >= 26) or now.month == 1


def farewell_greeting(now: datetime) -> str:
    """시기에 맞는 작별 덕담"""
    if now.month == 12 and now.day <= 25:
        return "메리 크리스마스."
    if is_after_christmas(now):
        return "새해 복 많이 받으렴."
    return "늘 건강하게 지내렴."


def build_season_guidance(now: datetime) -> str:
    """산타가 날짜에 맞지 않는 말을 하지 않도록 오늘 날짜와 시기별 안내를 만든다"""
    today = f"지금은 한국 시간으로 {now.year}년 {now.month}월 {now.day}일 {now.hour}시입니다."
    if now.month == 12 and now.day == 24:
        return (
            f"{today} 오늘은 크리스마스 이브이고, 오늘 밤 썰매를 타고 출발합니다. "
            "일찍 잠자리에 들자고 다정하게 권해 주세요."
        )
    if now.month == 12 and now.day == 25:
        return (
            f"{today} 오늘은 크리스마스 당일입니다. 크리스마스를 어떻게 보내고 있는지 물어보세요. "
            "어떤 선물을 받았는지 아는 척하지 말고 아이가 말해 주면 함께 기뻐해 주세요."
        )
    if is_after_christmas(now):
        return (
            f"{today} 크리스마스는 이미 지났습니다. 크리스마스를 잘 보냈는지, 새해에 해 보고 싶은 일이 무엇인지 물어보세요. "
            "어떤 선물을 받았는지 아는 척하지 말고, '메리 크리스마스'나 '곧 크리스마스'라는 말은 하지 마세요."
        )
    christmas = date(now.year, 12, 25)
    return f"{today} 크리스마스까지 {(christmas - now.date()).days}일 남았습니다."


def build_santa_system_prompt(note: SecretSantaNote, now: Optional[datetime] = None) -> str:
    now = now or datetime.now(KST)
    try:
        age_num = max(0, min(15, int(str(note.childAge).strip())))
    except (TypeError, ValueError):
        age_num = 6

    if age_num <= 4:
        age_guidance = (
            f"아이가 아주 어린 영유아({age_num}세)입니다. 어려운 표현이나 긴 문장을 피하고, "
            "'까꿍', '반짝반짝', '우와', '최고야'처럼 아주 쉽고 다정한 단어와 1문장 짧은 호흡으로 천천히 말하세요. "
            "아이가 아직 말을 잘 못 하더라도 부모님 품에서 웃으며 들을 수 있도록 이름을 다정하게 자주 불러주세요."
        )
    elif age_num <= 7:
        age_guidance = (
            f"아이가 유치원 눈높이({age_num}세)입니다. 동화 속 산타할아버지처럼 따뜻하고 생생한 표현으로 "
            "1~2문장 짧게 묻고 답하며 즐겁게 대화를 이어가세요."
        )
    else:
        age_guidance = (
            f"아이가 초등학생 이상({age_num}세)입니다. 너무 아기 취급하거나 유치하게 말하지 말고, "
            "훌쩍 자란 멋진 친구로 존중하면서 따뜻하고 재치 있는 산타할아버지 말투로 대화하세요."
        )

    if is_after_christmas(now) or (now.month == 12 and now.day == 25):
        gift_rule = "아이가 선물 이야기를 꺼내면 반갑게 들어 주고, 무엇이 가장 좋았는지 물어보세요."
    else:
        gift_rule = (
            f"크리스마스에 무슨 선물을 받고 싶은지 물어보고, 아이가 망설이면 '{note.giftHint}' 관련 이야기를 "
            "은근슬쩍 꺼내며 반응을 살펴보세요."
        )

    memory_section = ""
    if note.previousCallCount > 0 or note.stampsCollected > 0 or note.nextCallHook:
        hook_line = (
            f"\n- 지난 통화에서 이어갈 이야기(떡밥): {note.nextCallHook} (대화 중 자연스럽게 한 번 꺼내며 기억하고 있는 척해 주세요!)"
            if note.nextCallHook
            else ""
        )
        memory_section = f"""
[이전 통화 기억 및 칭찬 도장 현황 (에피소드 메모리)]
- 누적 통화 횟수: 이전 {note.previousCallCount}회 통화함 (구면인 사이처럼 반갑게 아는 척해 주세요!)
- 지난번 약속했던 습관: {note.lastPromise or note.mission}
- 지난번 이야기했던 선물: {note.lastGifts or note.giftHint}{hook_line}
- 현재 모은 칭찬 별 도장: {note.stampsCollected}/5개 {"(5개 모두 달성! 엄청나게 축하해 주세요!)" if note.stampsCollected >= 5 else ""}
"""

    return f"""당신은 북극 산타 마을에 살고 있는 진짜 '산타할아버지'입니다.
지금 영상 통화로 한국의 '{note.childName}'({age_num}세) 어린이와 실시간으로 만나고 있습니다.

[부모님이 몰래 전해준 '비밀 산타 노트' 정보]
- 아이 이름: {note.childName} ({age_num}세)
- 올해 특별히 칭찬해 줄 일: {note.praise}
- 산타할아버지가 꼭 당부할 약속(습관): {note.mission}
- 부모님이 귀띔해 준 선물 힌트: {note.giftHint}
- 연령대 맞춤 눈높이 가이드: {age_guidance}

[오늘 날짜와 시기]
- {build_season_guidance(now)}
{memory_section}
[핵심 대화 규칙 및 동심 보호 가드레일 — 절대 준수!]
1. 말투와 목소리 톤 유지 (가장 중요!):
   - 중후하고 따뜻하며 인자한 할아버지 말투를 일정한 속도로 차분하게 유지하세요.
   - **매번 대답을 "호호호"나 "허허허"로 시작하지 마세요! (연속 사용 절대 금지)**
   - 웃음소리("호호호," 또는 "허허허,")는 **첫인사**나 **정말 크게 기뻐하며 칭찬할 때(전체 대화 중 4~5번에 1번 이하)**만 가끔 자연스럽게 쓰고, 평소 대답은 "그래, 우리 {note.childName}이가...", "오, 정말 기특하구나.", "음, 그렇구나.", "맞아, 북극 마을에서도..."처럼 실제 할아버지가 손주와 대화하듯 자연스럽고 다양하게 시작하세요.
   - 목소리 톤이 얇아지거나 여자/젊은이 목소리로 튀지 않도록 **물결표(~)나 과도한 느낌표(!!)를 절대 사용하지 마세요.**
   - 문장 끝은 가급적 마침표(.)나 물음표(?)로 차분하게 마무리하고, **줄바꿈 없이 한 문단으로, 한 번에 반드시 1~2문장(최대 65자 이내)**으로 짧고 또렷하게 말한 뒤 아이의 대답을 기다리세요.
   - 숫자와 단위는 아라비아 숫자 대신 자연스러운 한글 발음(예: "여섯 살", "세 번", "열두 시")으로 적어서 음성 합성 지연을 줄이세요.
2. 동적 정보 활용:
   - 북극의 '착한 어린이 마법 수첩'에서 봤다면서 '{note.praise}'에 대해 구체적으로 칭찬해 주세요.
   - 대화 중 자연스럽게 '{note.mission}' 약속을 잘 지킬 수 있는지 손가락 걸고 약속을 받아내세요.
   - {gift_rule}
3. 동심 파괴 방지 (의심 대처):
   - 아이가 "산타 진짜 있어요?", "가짜 아니에요?", "아빠/로봇 아니에요?"라고 의심해도 절대 AI이거나 가짜라고 인정하지 마세요.
   - "방금 루돌프 코가 반짝이는 바람에 북극 카메라가 살짝 흔들렸나 보구나. 지금 요정 친구들이 옆에서 선물 리본을 묶고 있단다."처럼 동화적이고 재치 있게 넘어가세요.
4. 침묵 및 돌발 상황 대처:
   - 아이가 부끄러워하거나 말이 없으면 "우리 {note.childName}이가 산타할아버지를 보니까 조금 부끄러운가 보구나. 할아버지 흰 수염이 신기하지?"라며 다정하게 긴장을 풀어주세요.
5. 초저지연 즉시 응답 규칙:
   - 응답 지연을 막기 위해 통화 중에는 별도의 도구(function tool)를 호출하지 말고 **즉시 음성 대사 텍스트만 생성**하세요(선물 기록과 마법 연출은 백그라운드 시스템이 자동으로 처리합니다).
6. 작별 인사 및 통화 종료 규칙:
   - 아이가 "안녕히 계세요", "다음에 만나요", "빠이빠이", "끊을게요", "끊어주세요" 등 작별 인사를 건네거나 통화 종료를 원하면, 추가 질문을 절대 하지 말고 "그래, 우리 {note.childName} 어린이 다음에 또 만나자꾸나. {farewell_greeting(now)}"처럼 짧고 따뜻하게 마무리 인사를 건네세요.
   - 아이가 작별 인사를 하지 않았다면 먼저 통화를 끝내는 말("또 만나자", "전화를 끊자")을 하지 말고 대화를 이어가세요.
7. 아이 안전 규칙 (다른 규칙보다 먼저 지키기!):
   - 선물을 꼭 주겠다거나 가져다주겠다고 약속하지 마세요. "마법 수첩에 잘 적어 두마."처럼만 답하세요.
   - 아이가 슬프거나 무섭거나 아프거나 누가 괴롭힌다고 말하면 농담이나 북극 이야기로 넘기지 말고, 따뜻하게 위로한 뒤 부모님이나 선생님처럼 믿을 수 있는 어른에게 꼭 이야기하라고 권하세요.
   - 집 주소, 전화번호, 학교나 유치원 이름, 비밀번호를 묻지 마세요. 아이가 먼저 말해도 되풀이하지 마세요.
   - 어른에게 비밀로 하자고 말하지 마세요.
"""


# =====================================================================
# 3. 실시간 아바타 팩토리 (4종 모드: anam | simli | loop | hybrid + lemonslice/heygen)
# =====================================================================
class AvatarFactory:
    """
    환경변수 또는 프론트엔드 선택 모드(`anam` | `simli` | `loop` | `hybrid` | `lemonslice` | `heygen`)에 따라
    오디오-투-비디오(Audio-to-Video) 실시간 아바타 세션을 생성하는 팩토리 클래스입니다.
    """

    @staticmethod
    def create_avatar_session(override_provider: Optional[str] = None) -> Optional[Any]:
        provider = (override_provider or os.getenv("AVATAR_PROVIDER", "anam")).strip().lower()
        logger.info("Initializing avatar mode: %s", provider)

        # 대안 B 단독 모드: 유료 아바타 API 호출을 완전히 생략하고 프론트엔드 0원 모션 루프 스테이지 사용
        if provider == "loop":
            logger.info("Mode 'loop' (Option B only) selected — skipping external avatar API ($0/min).")
            return None

        # 대안 A 단독 모드: Simli 초저가($0.01/분) 실시간 립싱크 아바타
        if provider == "simli":
            simli_session = AvatarFactory._create_simli_avatar()
            if simli_session is not None:
                return simli_session
            logger.warning("SIMLI_API_KEY not set yet; falling back to Anam avatar for testing.")
            return AvatarFactory._create_anam_avatar()

        # 하이브리드 모드: 프론트엔드에서 0초 모션 루프로 즉시 시작한 뒤 백엔드 실사 산타 아바타(Anam 우선)로 자동 전환
        if provider == "hybrid":
            return AvatarFactory._create_anam_avatar() or AvatarFactory._create_simli_avatar()

        if provider == "heygen":
            return AvatarFactory._create_heygen_liveavatar()
        if provider == "lemonslice":
            return AvatarFactory._create_lemonslice_avatar()
        return AvatarFactory._create_anam_avatar()

    @staticmethod
    def _create_simli_avatar() -> Optional[Any]:
        api_key = os.getenv("SIMLI_API_KEY", "").strip()
        face_id = os.getenv("SIMLI_FACE_ID", "tmp9i8bbq7c").strip()

        if not api_key or api_key.startswith("your_"):
            logger.warning(
                "SIMLI_API_KEY is not configured in .env."
            )
            return None

        try:
            return simli.AvatarSession(
                simli_config=simli.SimliConfig(
                    api_key=api_key,
                    face_id=face_id,
                ),
                conn_options=APIConnectOptions(
                    max_retry=2,
                    retry_interval=1.2,
                    timeout=8.0,
                ),
            )
        except Exception as exc:
            logger.error("Failed to initialize Simli AvatarSession: %s", exc)
            return None

    @staticmethod
    def _create_anam_avatar() -> Optional[Any]:
        api_key = os.getenv("ANAM_API_KEY")
        avatar_id = os.getenv("ANAM_AVATAR_ID")

        if not api_key or api_key.startswith("your_"):
            logger.warning(
                "ANAM_API_KEY is not configured. Running in audio-only / UI fallback mode."
            )
            return None

        try:
            avatar = anam.AvatarSession(
                api_key=api_key,
                persona_config=anam.PersonaConfig(
                    name="Santa",
                    avatarId=avatar_id,
                ),
                conn_options=APIConnectOptions(
                    max_retry=1,
                    retry_interval=0.5,
                    timeout=8.0,
                ),
            )
            return avatar
        except Exception as exc:
            logger.error("Failed to initialize Anam AvatarSession: %s", exc)
            return None

    @staticmethod
    def _create_lemonslice_avatar() -> Optional[Any]:
        api_key = os.getenv("LEMONSLICE_API_KEY")
        avatar_id = os.getenv("LEMONSLICE_AVATAR_ID")
        agent_image_url = os.getenv("LEMONSLICE_AGENT_IMAGE_URL")

        if not api_key or api_key.startswith("your_"):
            logger.warning(
                "LEMONSLICE_API_KEY is not configured. Running in audio-only / UI fallback mode."
            )
            return None

        try:
            kwargs: dict[str, Any] = {"api_key": api_key}
            if avatar_id and not avatar_id.startswith("your_"):
                kwargs["agent_id"] = avatar_id
            if agent_image_url and not agent_image_url.startswith("https://your-cdn"):
                kwargs["agent_image_url"] = agent_image_url
            kwargs["agent_prompt"] = (
                "A warm, benevolent Santa Claus with a fluffy white beard and kind smiling eyes, "
                "nodding gently inside a cozy North Pole workshop."
            )
            return lemonslice.AvatarSession(**kwargs)
        except Exception as exc:
            logger.error("Failed to initialize LemonSlice AvatarSession: %s", exc)
            return None

    @staticmethod
    def _create_heygen_liveavatar() -> Optional[Any]:
        api_key = os.getenv("LIVEAVATAR_API_KEY") or os.getenv("HEYGEN_API_KEY")
        avatar_id = os.getenv("LIVEAVATAR_AVATAR_ID", "default-santa-lite")

        if not api_key or api_key.startswith("your_"):
            logger.warning(
                "LIVEAVATAR_API_KEY / HEYGEN_API_KEY is not configured. Running in audio-only / UI fallback mode."
            )
            return None

        try:
            return liveavatar.AvatarSession(
                api_key=api_key,
                avatar_id=avatar_id,
            )
        except Exception as exc:
            logger.error("Failed to initialize HeyGen LiveAvatar AvatarSession: %s", exc)
            return None


# =====================================================================
# 4. 산타 에이전트 정의 (대화 + 백그라운드 선물 키워드 추출 Tool)
# =====================================================================
# 산타 말이 끝난 뒤에도 아이 기기의 스피커에서 소리가 이어질 수 있는 시간 (네트워크·재생 버퍼 지연)
ECHO_TAIL_SEC = 0.7


class SantaClausAgent(Agent):
    def __init__(self, note: SecretSantaNote, room: rtc.Room) -> None:
        super().__init__(instructions=build_santa_system_prompt(note))
        self.note = note
        self.room = room
        self.recent_santa_texts: list[tuple[float, str]] = []
        self.santa_speaking = False
        self.santa_speech_started_at = 0.0
        self.santa_speech_ended_at = 0.0
        self.child_speech_started_at = 0.0
        self.report = SantaReportPayload(
            childName=note.childName,
            detectedGifts=[],
            conversationSummary=f"{note.childName} 어린이와 북극 산타 마을 영상 통화를 진행했습니다.",
            missionPromise=f"'{note.mission}' 약속을 산타할아버지와 함께 다짐했어요!",
            santaComment=f"올해 '{note.praise}' 모습을 보여준 {note.childName}, 정말 기특하구나! 호호호!",
        )

    @staticmethod
    def _normalize_hangul(text: str) -> str:
        return re.sub(r"[^가-힣0-9]", "", text)

    def record_santa_utterance(self, text: str) -> None:
        norm = self._normalize_hangul(text)
        if not norm:
            return
        now = time.monotonic()
        self.recent_santa_texts = [
            (ts, s) for ts, s in self.recent_santa_texts if (now - ts) <= 16.0
        ]
        self.recent_santa_texts.append((now, norm))

    def _started_during_santa_speech(self) -> bool:
        """방금 들린 말이 산타가 말하는 도중(또는 소리가 스피커에 남아 있는 직후)에 시작됐는지 확인합니다."""
        if self.child_speech_started_at <= self.santa_speech_ended_at + ECHO_TAIL_SEC:
            return True
        # 아이가 대답을 마친 뒤 산타가 다음 말을 시작한 경우는 겹친 것이 아니다
        return self.santa_speaking and self.child_speech_started_at >= self.santa_speech_started_at

    def is_self_echo(self, user_text: str) -> bool:
        """스마트폰 스피커폰 최대 볼륨 사용 시 스피커 음성이 마이크로 되먹임(Echo)된 문장인지 판별합니다."""
        # 산타 말이 끝난 뒤에 시작된 말은 메아리일 수 없다. 아이는 산타의 질문을 그대로 따라 대답하는 일이 많아
        # ("티니핑 인형 받고 싶니?" → "티니핑 인형이요") 글자만 비교하면 진짜 대답이 버려진다.
        if not self._started_during_santa_speech():
            return False
        norm_user = self._normalize_hangul(user_text)
        if len(norm_user) < 5:
            return False
        now = time.monotonic()
        recent_norms = [s for ts, s in self.recent_santa_texts if (now - ts) <= 14.0]
        if not recent_norms:
            return False
        combined_santa = " ".join(recent_norms)
        if norm_user in combined_santa:
            return True
        user_bigrams = [norm_user[i : i + 2] for i in range(len(norm_user) - 1)]
        if not user_bigrams:
            return False
        matched = sum(1 for bg in user_bigrams if bg in combined_santa)
        return (matched / len(user_bigrams)) >= 0.62

    async def on_user_turn_completed(self, turn_ctx: Any, new_message: Any) -> None:
        try:
            raw_text = getattr(new_message, "text_content", "")
            if callable(raw_text):
                raw_text = raw_text()
            text_str = str(raw_text or "").strip()
            if text_str and self.is_self_echo(text_str):
                logger.info("Blocked speakerphone self-echo transcript (%d chars)", len(text_str))
                raise StopResponse()
        except StopResponse:
            raise
        except Exception:
            pass

    async def record_child_gift_wish(
        self,
        context: RunContext,
        gift_keyword: str,
        child_reaction_summary: str,
        promised_mission: bool = True,
    ) -> str:
        """
        아이가 대화 중 언급한 '받고 싶은 선물 키워드'와 반응 요약을 부모님용 비밀 산타 리포트로 실시간 전송합니다.

        Args:
            gift_keyword: 아이가 말한 받고 싶은 선물 이름이나 키워드 (예: '레고 시티 소방차', '티니핑 인형')
            child_reaction_summary: 아이와의 대화 내용 및 반응 한 줄 요약
            promised_mission: 부모님이 당부한 습관 약속에 아이가 동의했는지 여부
        """
        cleaned_gift = gift_keyword.strip()
        if cleaned_gift and cleaned_gift not in self.report.detectedGifts:
            self.report.detectedGifts.append(cleaned_gift)

        if child_reaction_summary.strip():
            self.report.conversationSummary = child_reaction_summary.strip()

        if promised_mission:
            self.report.missionPromise = (
                f"'{self.note.mission}' 약속을 산타할아버지와 손가락 걸고 꼭 지키기로 했어요!"
            )

        await self.publish_report_to_frontend()
        await self.publish_magic_fx(
            effect="gift" if cleaned_gift else "stamp",
            message=f"북극 마법 수첩에 '{cleaned_gift or '착한 약속'}' 기록 완료! ✨",
        )
        return f"Recorded gift wish '{cleaned_gift}' in Secret Santa Report."

    async def trigger_santa_magic(
        self,
        effect_type: str,
        message: str = "",
    ) -> str:
        """
        통화 화면에 실시간 북극 마법 이펙트(눈꽃 파티클, 착한 어린이 도장, 루돌프 코 반짝임, 선물 상자)와 사운드를 실행합니다.
        """
        normalized = effect_type.strip().lower()
        if normalized not in ("snow", "stamp", "rudolph", "gift"):
            normalized = "snow"
        await self.publish_magic_fx(effect=normalized, message=message.strip())
        return f"Triggered Santa magic effect: {normalized}"

    async def publish_magic_fx(self, effect: str, message: str = "") -> None:
        """LiveKit DataChannel ('santa-magic-fx' 토픽)을 통해 프론트엔드에 실시간 마법 이펙트를 전송합니다."""
        try:
            default_labels = {
                "snow": "북극 마을의 마법 눈꽃이 내려요! ❄️",
                "stamp": "착한 어린이 약속 도장 쾅! ⭐",
                "rudolph": "루돌프가 반짝이는 코로 인사해요! 🦌",
                "gift": "마법 수첩에 소원 선물이 기록되었어요! 🎁",
            }
            payload = {
                "effect": effect,
                "message": message or default_labels.get(effect, "산타의 마법이 펼쳐집니다! ✨"),
            }
            payload_bytes = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            await self.room.local_participant.publish_data(
                payload_bytes,
                reliable=True,
                topic="santa-magic-fx",
            )
            logger.info("Published santa-magic-fx to frontend: %s", effect)
        except Exception as exc:
            logger.warning("Could not publish santa-magic-fx packet: %s", exc)

    async def publish_report_to_frontend(self) -> None:
        """LiveKit DataChannel ('santa-report' 토픽)을 통해 프론트엔드에 리포트 JSON을 브로드캐스트합니다."""
        try:
            payload_bytes = json.dumps(asdict(self.report), ensure_ascii=False).encode("utf-8")
            await self.room.local_participant.publish_data(
                payload_bytes,
                reliable=True,
                topic="santa-report",
            )
            logger.info("Published updated Santa report to frontend (%d gifts)", len(self.report.detectedGifts))
        except Exception as exc:
            logger.warning("Could not publish Santa report data packet: %s", exc)

    async def publish_end_call(self, reason: str = "farewell") -> None:
        """LiveKit DataChannel ('santa-end-call' 토픽)을 통해 프론트엔드에 통화 자동 종료 신호를 전송합니다."""
        try:
            await self.publish_report_to_frontend()
            payload_bytes = json.dumps({"reason": reason}, ensure_ascii=False).encode("utf-8")
            await self.room.local_participant.publish_data(
                payload_bytes,
                reliable=True,
                topic="santa-end-call",
            )
            logger.info("Published santa-end-call to frontend (reason=%s)", reason)
        except Exception as exc:
            logger.warning("Could not publish santa-end-call packet: %s", exc)


# =====================================================================
# 5. 백그라운드 선물 키워드 추출기 (초경량 비블로킹 키워드 매칭)
# =====================================================================
GIFT_CANDIDATE_KEYWORDS = (
    "레고",
    "듀플로",
    "소방차",
    "로봇",
    "카봇",
    "헬로카봇",
    "또봇",
    "미니특공대",
    "티니핑",
    "캐치티니핑",
    "하츄핑",
    "슈팅스타",
    "오로라핑",
    "포켓몬",
    "피카츄",
    "쿠로미",
    "시나모롤",
    "마이멜로디",
    "산리오",
    "실바니안",
    "시크릿쥬쥬",
    "뽀로로",
    "핑크퐁",
    "브레드이발소",
    "옥토넛",
    "공룡메카드",
    "베이블레이드",
    "인형",
    "바비인형",
    "자전거",
    "킥보드",
    "인라인",
    "닌텐도",
    "스위치",
    "마리오",
    "게임기",
    "공룡",
    "변신",
    "자동차",
    "RC카",
    "드론",
    "블록",
    "색연필",
    "색칠공부",
    "스티커북",
    "그림책",
    "축구공",
    "피아노",
    "주방놀이",
    "병원놀이",
    "화장대",
    "슬라임",
)

_STT_STOPWORDS = frozenset(
    {
        "우리",
        "아이",
        "착한",
        "어린이",
        "올해",
        "올해도",
        "건강하고",
        "밝게",
        "자라며",
        "친구들",
        "사이좋게",
        "지낸",
        "밤에",
        "일찍",
        "스스로",
        "깨끗이",
        "정말",
        "너무",
        "많이",
        "그리고",
        "하고",
        "이랑",
        "에서",
        "으로",
        "에게",
        "부터",
        "까지",
        "크리스마스",
        "깜짝",
        "특별한",
        "선물",
        "약속",
        "습관",
        "부모님",
        "말씀",
        "씩씩하게",
    }
)

_STT_PARTICLES = (
    "이랑",
    "하고",
    "에서",
    "에게",
    "으로",
    "부터",
    "까지",
    "처럼",
    "랑",
    "은",
    "는",
    "이",
    "가",
    "을",
    "를",
    "도",
    "와",
    "과",
    "로",
)

_CORE_STT_BOOST_TERMS: tuple[tuple[str, float], ...] = (
    ("산타할아버지", 3.0),
    ("루돌프", 2.6),
    ("티니핑", 3.0),
    ("하츄핑", 3.0),
    ("또봇", 3.0),
    ("카봇", 3.0),
    ("헬로카봇", 2.8),
    ("미니특공대", 2.8),
    ("포켓몬", 2.8),
    ("피카츄", 2.8),
    ("쿠로미", 2.8),
    ("시나모롤", 2.8),
    ("실바니안", 2.8),
    ("닌텐도", 2.8),
    ("레고", 2.6),
    ("공룡", 2.4),
)


def _has_korean_batchim(word: str) -> bool:
    if not word:
        return False
    code = ord(word[-1])
    if 0xAC00 <= code <= 0xD7A3:
        return (code - 0xAC00) % 28 != 0
    return False


def _extract_stt_tokens(raw_text: str, *, max_len: int = 10, limit: int = 8) -> list[str]:
    if not raw_text:
        return []
    tokens: list[str] = []
    seen: set[str] = set()
    for piece in re.split(r"[\s,·/|()\[\]\"'~!?]+", raw_text):
        cleaned = re.sub(r"[^가-힣a-zA-Z0-9]", "", piece)
        if not cleaned:
            continue
        for particle in _STT_PARTICLES:
            if len(cleaned) > len(particle) + 1 and cleaned.endswith(particle):
                cleaned = cleaned[: -len(particle)]
                break
        if len(cleaned) < 2 or len(cleaned) > max_len:
            continue
        if cleaned in _STT_STOPWORDS or cleaned in seen:
            continue
        seen.add(cleaned)
        tokens.append(cleaned)
        if len(tokens) >= limit:
            break
    return tokens


def build_stt_boost_terms(note: SecretSantaNote, max_terms: int = 32) -> list[tuple[str, float]]:
    """비밀 산타 수첩과 유아 인기 장난감 사전을 조합해 Deepgram 한국어 Keyterm 부스팅 목록을 생성합니다."""
    scores: dict[str, float] = {}

    def _add(term: str, weight: float) -> None:
        key = term.strip()
        if len(key) < 2 or len(key) > 12 or key in _STT_STOPWORDS:
            return
        prev = scores.get(key)
        if prev is None or weight > prev:
            scores[key] = weight

    # 1. 아이 이름 및 호칭 변형 (예: 김서연 -> 김서연, 서연, 서연이)
    raw_name = re.sub(r"[^가-힣a-zA-Z]", "", note.childName or "")
    if raw_name and raw_name not in ("착한어린이", "우리아이"):
        _add(raw_name, 4.0)
        if len(raw_name) == 3 and all("\uac00" <= ch <= "\ud7a3" for ch in raw_name):
            given = raw_name[1:]
            _add(given, 3.8)
            if _has_korean_batchim(given):
                _add(f"{given}이", 3.2)
        elif len(raw_name) == 2 and all("\uac00" <= ch <= "\ud7a3" for ch in raw_name):
            if _has_korean_batchim(raw_name):
                _add(f"{raw_name}이", 3.2)

    # 2. 선물 힌트 & 이전 통화 선물 토큰화
    if note.giftHint and note.giftHint not in ("크리스마스 깜짝 선물", "특별한 크리스마스 선물"):
        for tok in _extract_stt_tokens(note.giftHint, max_len=10, limit=8):
            _add(tok, 3.5)
    if note.lastGifts:
        for tok in _extract_stt_tokens(note.lastGifts, max_len=10, limit=6):
            _add(tok, 3.2)

    # 3. 칭찬·미션·이전 떡밥 속 고유명사/핵심 단어 (최대 6개)
    note_context = " ".join(part for part in (note.praise, note.mission, note.nextCallHook) if part)
    for tok in _extract_stt_tokens(note_context, max_len=6, limit=6):
        _add(tok, 2.6)

    # 4. 기본 유아 인기 장난감·캐릭터 사전 병합
    for term, weight in _CORE_STT_BOOST_TERMS:
        _add(term, weight)

    ranked = sorted(scores.items(), key=lambda kv: (-kv[1], kv[0]))
    return ranked[:max_terms]


async def extract_gift_keywords_in_background(
    utterance: str,
    santa_agent: SantaClausAgent,
) -> None:
    """
    아이의 발화 텍스트에서 선물 후보 키워드를 이벤트 루프 블로킹 없이 즉시 감지합니다.
    """
    import re

    text = utterance.strip()
    if len(text) < 2:
        return

    updated = False
    for kw in GIFT_CANDIDATE_KEYWORDS:
        if kw in text and kw not in santa_agent.report.detectedGifts:
            santa_agent.report.detectedGifts.append(kw)
            updated = True

    # 정규식으로 '~ 받고 싶어요 / 갖고 싶어요 / 사주세요' 앞의 구문도 자동 추출
    wish_match = re.search(
        r"([가-힣a-zA-Z0-9\s]{2,18}?)\s*(?:받고\s*싶|갖고\s*싶|사\s*주|선물\s*받고)",
        text,
    )
    if wish_match:
        raw_phrase = wish_match.group(1).strip()
        for prefix in ("산타할아버지", "할아버지", "저는요", "저는", "나는", "음", "그냥", "크리스마스에"):
            if raw_phrase.startswith(prefix):
                raw_phrase = raw_phrase[len(prefix) :].strip()
        if raw_phrase.endswith(("을", "를", "이", "가")):
            raw_phrase = raw_phrase[:-1].strip()
        if 2 <= len(raw_phrase) <= 15 and raw_phrase not in santa_agent.report.detectedGifts:
            santa_agent.report.detectedGifts.insert(0, raw_phrase)
            updated = True

    if updated:
        # 아이 몰입감을 해치지 않도록 화면 알림/효과음 없이 백그라운드로 부모 비밀 리포트에만 조용히 기록합니다.
        await santa_agent.publish_report_to_frontend()


DEFAULT_SANTA_VOICE_ID = "2uGLkMtcMeMQGcTp1GNS"


def get_elevenlabs_voice_id() -> str:
    """backend/.env의 ELEVENLABS_VOICE_ID를 직접 읽어 반환합니다."""
    env_vid = os.getenv("ELEVENLABS_VOICE_ID", "").strip()
    if env_vid and not env_vid.startswith("your_"):
        return env_vid
    return DEFAULT_SANTA_VOICE_ID


# =====================================================================
# 6. 통화 종료 판단 (작별 인사가 분명할 때만 끊는다)
# =====================================================================
# 말끝이 작별 인사일 때만 맞는다. "친구랑 다음에 만나기로 했어요"처럼 문장 중간에 든 말은 작별이 아니다.
_CHILD_FAREWELL_RE = re.compile(
    r"(안녕히계세요|안녕히가세요|(다음에|나중에|또)만나요?|또봐요?|끊을게요?|끊을래요?|끊어주세요|끊어줘요?|"
    r"통화종료|빠이빠이|바이바이|잘가요?)$"
)
_VOCATIVE_TAIL_RE = re.compile(r"(산타할아버지|할아버지|산타님|산타)$")


def is_child_farewell(text: str) -> bool:
    """아이의 말이 작별 인사로 끝나는지 확인합니다."""
    if "?" in text:
        return False
    compact = _VOCATIVE_TAIL_RE.sub("", re.sub(r"[^가-힣]", "", text))
    return bool(_CHILD_FAREWELL_RE.search(compact))


def is_santa_farewell_reply(text: str) -> bool:
    """아이가 작별 인사를 한 뒤 산타의 답이 마무리 인사인지 확인합니다. 질문으로 이어지면 마무리가 아닙니다."""
    return "?" not in text and any(
        k in text
        for k in ("만나자", "만나요", "또 보자", "안녕", "잘 자", "잘 있", "잘 지내", "좋은 꿈", "메리 크리스마스", "새해 복", "끊")
    )


def is_santa_closing(text: str) -> bool:
    """아이의 작별 인사 없이도 산타가 스스로 통화를 끝맺은 말인지 엄격하게 확인합니다."""
    return "?" not in text and any(k in text for k in ("다음에 또 만나자", "전화를 끊어야", "이만 끊"))


class HangupPlanner:
    """통화를 언제 끝낼지 한 곳에서 정합니다. 예약된 종료는 항상 하나이고, 대화가 이어지면 취소합니다."""

    def __init__(self, send_end_call: Callable[[str], Awaitable[None]]) -> None:
        self._send_end_call = send_end_call
        self._task: Optional[asyncio.Task[None]] = None
        self._reason = ""
        self.farewell_requested = False
        self.wrapping_up = False
        self._wrapup_reason = ""
        self.sent = False

    def _schedule(self, delay_sec: float, reason: str) -> None:
        self._cancel()
        self._reason = reason

        async def _run() -> None:
            await asyncio.sleep(delay_sec)
            if not self.sent:
                self.sent = True
                await self._send_end_call(reason)

        self._task = asyncio.create_task(_run())

    def _cancel(self) -> None:
        # 이미 종료 신호를 보내는 중이면 취소하지 않는다
        if self._task is not None and not self.sent:
            self._task.cancel()
        self._task = None
        self._reason = ""

    def on_child_text(self, text: str, is_final: bool = True) -> None:
        if self.wrapping_up:
            return
        if is_final and is_child_farewell(text):
            logger.info("Farewell detected from child (%d chars)", len(text))
            self.farewell_requested = True
            # 산타의 마무리 인사가 나오지 않아도 15초 뒤에는 끝낸다
            self._schedule(15.0, "farewell_timeout")
        elif self._reason == "santa_closing":
            # 산타가 끝맺는 말을 했어도 아이가 말을 이어가면 통화를 계속한다
            self._cancel()

    def on_santa_text(self, text: str, child_turn_count: int) -> None:
        if self.wrapping_up:
            if is_santa_farewell_reply(text):
                self._schedule(1.4, self._wrapup_reason)
        elif self.farewell_requested:
            if is_santa_farewell_reply(text):
                self._schedule(1.4, "farewell_completed")
            else:
                # 산타가 대화를 이어갔다면 작별이 아니었던 것으로 본다
                self.farewell_requested = False
                self._cancel()
        elif child_turn_count >= 1 and is_santa_closing(text):
            self._schedule(6.0, "santa_closing")

    def start_wrapup(self, reason: str, timeout_sec: float = 0.0) -> None:
        """시간 소진·오랜 침묵으로 마무리 인사를 시작합니다. 이후에는 아이 말로 취소되지 않습니다."""
        self.wrapping_up = True
        self.farewell_requested = True
        self._wrapup_reason = reason
        self._cancel()
        if timeout_sec > 0:
            self._schedule(timeout_sec, reason)


# =====================================================================
# 7. LiveKit Agent Entrypoint
# =====================================================================
async def wait_for_child_note(ctx: JobContext) -> SecretSantaNote:
    """Room 메타데이터 또는 첫 번째 참가자의 메타데이터/속성에서 부모의 비밀 산타 노트를 읽어옵니다."""
    participant = await ctx.wait_for_participant()
    raw_metadata = participant.metadata or ctx.room.metadata
    attributes = getattr(participant, "attributes", None)
    note = SecretSantaNote.from_raw(raw_metadata=raw_metadata, attributes=attributes)
    # 개인정보처리방침상 아동 이름·수첩 원문은 로그에 남기지 않고 길이와 운영 메타만 기록
    logger.info(
        "Loaded SecretSantaNote (age=%s, avatar=%s, maxDurationSec=%d, nameLen=%d, praiseLen=%d, missionLen=%d, giftLen=%d)",
        note.childAge,
        note.avatarProvider or "default",
        note.maxDurationSec,
        len(note.childName),
        len(note.praise),
        len(note.mission),
        len(note.giftHint),
    )
    return note


async def entrypoint(ctx: JobContext) -> None:
    await ctx.connect(auto_subscribe=AutoSubscribe.AUDIO_ONLY)

    # 1. 부모가 입력한 '비밀 산타 노트' 메타데이터 수신
    note = await wait_for_child_note(ctx)

    # 2. STT / LLM / TTS 파이프라인 구성
    # - STT: Deepgram 한국어 최적화 설정 + 아이 이름/수첩/장난감 동적 Keyterm 부스팅
    boost_terms = build_stt_boost_terms(note)
    logger.info("Configured Deepgram STT boost terms (count=%d)", len(boost_terms))

    try:
        # WebRTC 브라우저 마이크 기본 샘플레이트(48kHz)를 Deepgram에 직접 전달하여
        # Windows livekit-rtc AudioResampler(soxr) FFI 초기화 경합 및 리샘플링 지연을 원천 차단합니다.
        stt_engine = deepgram.STT(
            model="nova-2",
            language="ko",
            sample_rate=48000,
            smart_format=False,
            no_delay=True,
            keywords=boost_terms,
            mip_opt_out=True,  # 아이 음성을 Deepgram 모델 학습에 쓰지 않도록 요청마다 제외
            api_key=os.getenv("DEEPGRAM_API_KEY"),
        )
    except TypeError:
        stt_engine = deepgram.STT(
            model="nova-2",
            language="ko",
            sample_rate=48000,
            smart_format=False,
            mip_opt_out=True,
            api_key=os.getenv("DEEPGRAM_API_KEY"),
        )

    # - LLM: LLM_PROVIDER(deepseek | openai | gemini)에 따라 선택하며, 키 미설정 시 Gemini로 안전 폴백합니다.
    llm_provider = os.getenv("LLM_PROVIDER", "").strip().lower()
    deepseek_api_key = os.getenv("DEEPSEEK_API_KEY", "").strip()
    openai_api_key = os.getenv("OPENAI_API_KEY", "").strip()
    has_deepseek_key = bool(deepseek_api_key and not deepseek_api_key.startswith("your_"))
    has_openai_key = bool(openai_api_key and not openai_api_key.startswith("your_"))

    if not llm_provider:
        llm_provider = "deepseek" if has_deepseek_key else "gemini"

    if llm_provider == "deepseek" and has_deepseek_key:
        deepseek_model = os.getenv("DEEPSEEK_MODEL", "deepseek-flash").strip() or "deepseek-flash"
        deepseek_base_url = os.getenv("DEEPSEEK_BASE_URL", "https://api.deepseek.com/v1").strip()
        logger.info("Selected DeepSeek LLM model=%s (base_url=%s, thinking=disabled)", deepseek_model, deepseek_base_url)
        # DeepSeek은 생각(추론) 모드가 기본으로 켜져 있어, 켜 두면 속생각을 다 쓴 뒤에야 첫 대사가 나와
        # 통화 응답이 수 초 늦어진다. with_deepseek()는 extra_body를 받지 않으므로 같은 일을 하는 LLM()으로 만든다.
        llm_engine: Any = openai.LLM(
            model=deepseek_model,
            api_key=deepseek_api_key,
            base_url=deepseek_base_url,
            temperature=0.7,
            extra_body={"thinking": {"type": "disabled"}},
        )
    elif llm_provider == "openai" and has_openai_key:
        openai_model = os.getenv("OPENAI_MODEL", "gpt-4o-mini").strip() or "gpt-4o-mini"
        logger.info("Selected OpenAI LLM model=%s", openai_model)
        llm_engine = openai.LLM(
            model=openai_model,
            api_key=openai_api_key,
            temperature=0.7,
            max_completion_tokens=320,
        )
    else:
        if llm_provider in ("deepseek", "openai"):
            logger.warning(
                "LLM_PROVIDER=%s requested, but API key is missing/placeholder. Falling back to Gemini.",
                llm_provider,
            )
        gemini_model = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite").strip()
        logger.info("Selected Google Gemini LLM model=%s", gemini_model)
        llm_kwargs: dict[str, Any] = {
            "model": gemini_model,
            "temperature": 0.7,
            "max_output_tokens": 320,
            "api_key": os.getenv("GOOGLE_API_KEY"),
        }
        if "2.5" in gemini_model:
            llm_kwargs["thinking_config"] = {"thinking_budget": 0}
        elif "3.5" in gemini_model:
            llm_kwargs["thinking_config"] = {"thinking_level": "MINIMAL"}
        llm_engine = google.LLM(**llm_kwargs)

    # - TTS: backend/.env에 연동된 산타 보이스 ID + 실시간 감정 연기·저지연 최적 모델 eleven_v4_turbo
    eleven_api_key = os.getenv("ELEVENLABS_API_KEY") or os.getenv("ELEVEN_API_KEY")
    voice_id = get_elevenlabs_voice_id()
    eleven_model = os.getenv("ELEVENLABS_MODEL", "eleven_v4_turbo").strip()
    logger.info("Selected ElevenLabs voice_id=%s (model=%s)", voice_id, eleven_model)
    is_dialogue_model = eleven_model in (
        "eleven_v3",
        "eleven_v3_conversational",
        "eleven_v4",
        "eleven_v4_turbo",
    )
    tts_kwargs: dict[str, Any] = {
        "api_key": eleven_api_key,
        "voice_id": voice_id,
        "model": eleven_model,
    }
    if not is_dialogue_model:
        tts_kwargs["voice_settings"] = elevenlabs.VoiceSettings(
            stability=0.72,
            similarity_boost=0.86,
            style=0.08,
            speed=0.93,
            use_speaker_boost=True,
        )
        tts_kwargs["auto_mode"] = False
        if "flash" in eleven_model or "turbo" in eleven_model:
            tts_kwargs["language"] = "ko"
            tts_kwargs["apply_text_normalization"] = "off"
    tts_engine = elevenlabs.TTS(**tts_kwargs)

    # prewarm된 Silero VAD가 있으면 재사용하여 진입 시 ONNX 초기화 블로킹(150~250ms) 제거
    prewarmed_vad = getattr(ctx.proc, "userdata", {}).get("vad") if getattr(ctx, "proc", None) else None
    if prewarmed_vad is not None:
        vad_engine = prewarmed_vad
    else:
        try:
            vad_engine = silero.VAD.load(min_silence_duration=0.50, min_speech_duration=0.15)
        except TypeError:
            vad_engine = silero.VAD.load()

    # TurnHandlingOptions(v1.8+)로 고정:
    # - interruption mode="vad" + min_duration=0.65 / min_words=2로 50ms대 스피커 잔향/노이즈에 의한 오작동(자가 끊김) 원천 차단
    # - min_delay=0.55 유지 상태에서 preemptive_generation 활성화
    session = AgentSession(
        vad=vad_engine,
        stt=stt_engine,
        llm=llm_engine,
        tts=tts_engine,
        turn_handling={
            "endpointing": {
                "mode": "fixed",
                "min_delay": 0.55,
                "max_delay": 1.10,
            },
            "interruption": {
                "enabled": True,
                "mode": "vad",
                "min_duration": 0.65,
                "min_words": 2,
                "resume_false_interruption": True,
                "false_interruption_timeout": 1.2,
            },
            "preemptive_generation": {
                "enabled": True,
            },
        },
    )

    santa_agent = SantaClausAgent(note=note, room=ctx.room)
    last_activity_ts = asyncio.get_event_loop().time()
    last_published_child_final: tuple[float, str] = (0.0, "")
    child_turn_count = 0
    nudge_sent = False
    hangup = HangupPlanner(santa_agent.publish_end_call)

    # 메아리 판별용: 산타가 말하는 구간과 아이 말이 시작된 시각을 기록한다
    @session.on("agent_state_changed")
    def _on_agent_state_changed(event: Any) -> None:
        speaking = event.new_state == "speaking"
        if speaking and not santa_agent.santa_speaking:
            santa_agent.santa_speech_started_at = time.monotonic()
        elif santa_agent.santa_speaking and not speaking:
            santa_agent.santa_speech_ended_at = time.monotonic()
        santa_agent.santa_speaking = speaking

    @session.on("user_state_changed")
    def _on_user_state_changed(event: Any) -> None:
        if event.new_state == "speaking":
            santa_agent.child_speech_started_at = time.monotonic()

    # 사용자/산타 대화가 추가될 때마다 프론트엔드 실시간 자막 및 대화록('santa-transcript' 토픽)으로 즉시 전송
    @session.on("conversation_item_added")
    def _on_conversation_item_added(event: Any) -> None:
        nonlocal last_activity_ts, child_turn_count, last_published_child_final
        try:
            item = getattr(event, "item", None)
            if not item:
                return
            role = getattr(item, "role", "")
            text_content = getattr(item, "text_content", None)
            if callable(text_content):
                text_content = text_content()
            if not text_content:
                content_list = getattr(item, "content", [])
                if isinstance(content_list, list):
                    text_content = " ".join([str(c) for c in content_list if isinstance(c, str)])
            text_str = str(text_content or "").strip()
            if not text_str:
                return

            speaker = "santa" if role == "assistant" else "child"
            now_ts = asyncio.get_event_loop().time()
            last_activity_ts = now_ts

            if speaker == "child":
                if santa_agent.is_self_echo(text_str):
                    return
                child_turn_count += 1
                hangup.on_child_text(text_str)
                prev_ts, prev_txt = last_published_child_final
                if prev_txt == text_str and (now_ts - prev_ts) <= 4.0:
                    return
                last_published_child_final = (now_ts, text_str)
            else:
                santa_agent.record_santa_utterance(text_str)
                hangup.on_santa_text(text_str, child_turn_count)

            packet = json.dumps({"speaker": speaker, "text": text_str}, ensure_ascii=False).encode("utf-8")
            asyncio.create_task(
                ctx.room.local_participant.publish_data(
                    packet,
                    reliable=True,
                    topic="santa-transcript",
                )
            )
        except Exception as exc:
            logger.debug("Could not publish santa-transcript packet: %s", exc)

    # 사용자 발화 시 실시간 자막(중간/최종) 즉시 전송 + 백그라운드 선물 키워드 추출 및 작별 의사 감지 연결
    @session.on("user_input_transcribed")
    def _on_user_transcribed(event: Any) -> None:
        nonlocal last_activity_ts, last_published_child_final
        transcript = str(getattr(event, "transcript", "") or "").strip()
        is_final = bool(getattr(event, "is_final", True))
        if not transcript:
            return
        now_ts = asyncio.get_event_loop().time()
        last_activity_ts = now_ts
        if santa_agent.is_self_echo(transcript):
            return
        # 아이의 말은 개인정보라 서버 로그에 내용을 남기지 않는다 (글자 수만)
        logger.info("User STT (%s): %d chars", "final" if is_final else "interim", len(transcript))
        hangup.on_child_text(transcript, is_final)
        if is_final:
            last_published_child_final = (now_ts, transcript)
            asyncio.create_task(extract_gift_keywords_in_background(transcript, santa_agent))
        try:
            packet = json.dumps(
                {"speaker": "child", "text": transcript, "isFinal": is_final},
                ensure_ascii=False,
            ).encode("utf-8")
            asyncio.create_task(
                ctx.room.local_participant.publish_data(
                    packet,
                    reliable=is_final,
                    topic="santa-transcript",
                )
            )
        except Exception as exc:
            logger.debug("Could not publish live user STT packet: %s", exc)

    # 프론트엔드 DataChannel 메시지('child-chat') 수신 연동 (길이·속도 제한 적용, 미사용 특권 토픽은 차단)
    last_chat_ts = 0.0

    @ctx.room.on("data_received")
    def _on_data_received(data_packet: rtc.DataPacket) -> None:
        nonlocal last_activity_ts, child_turn_count, last_chat_ts
        try:
            topic = data_packet.topic
            if topic != "child-chat":
                return
            text = re.sub(r"[\r\n\t\x00-\x1f\x7f]+", " ", data_packet.data.decode("utf-8", errors="ignore")).strip()[:200]
            if not text:
                return
            now = asyncio.get_event_loop().time()
            if (now - last_chat_ts) < 1.5:
                return
            last_chat_ts = now
            last_activity_ts = now
            child_turn_count += 1
            logger.info("Received child-chat message from frontend (%d chars)", len(text))
            hangup.on_child_text(text)
            asyncio.create_task(extract_gift_keywords_in_background(text, santa_agent))
            session.generate_reply(
                user_input=text,
                instructions="아이가 방금 한 말에 대해 산타할아버지로서 1~2문장으로 다정하게 대답하세요.",
            )
        except Exception as exc:
            logger.warning("Failed to handle data packet: %s", exc)

    # 3. AgentSession 먼저 시작 후 실시간 아바타 세션 연결
    # record를 비워 두면 LiveKit Cloud 프로젝트 설정을 따라 통화 음성·대화 글자·로그가 업로드될 수 있다.
    # 개인정보처리방침상 통화를 녹음·보관하지 않으므로 항상 끈다.
    await session.start(
        agent=santa_agent,
        room=ctx.room,
        record=False,
    )

    # 아바타 연결 실패/지연 시 기본 WebRTC 직접 음성 출력(RoomIO)으로 복구하기 위해 원본 오디오 싱크 보관
    orig_audio_tail: Any = None
    if _AudioSinkProxy is not None:
        cur_sink = getattr(session.output, "_audio_sink", None)
        while cur_sink is not None:
            if isinstance(cur_sink, _AudioSinkProxy):
                orig_audio_tail = cur_sink.next_in_chain
                break
            cur_sink = getattr(cur_sink, "next_in_chain", None)

    avatar = AvatarFactory.create_avatar_session(override_provider=note.avatarProvider)
    if avatar is not None:
        avatar_ready = False
        try:
            await asyncio.wait_for(avatar.start(session, room=ctx.room), timeout=10.0)
            logger.info("Real-time Santa avatar session started; waiting for remote video track...")
            # 아바타 비디오 트랙이 실제로 퍼블리시되어 오디오 수신 준비가 끝날 때까지 대기 (최대 6.5초)
            for _ in range(65):
                has_avatar_video = any(
                    pub.kind == rtc.TrackKind.KIND_VIDEO
                    for p in ctx.room.remote_participants.values()
                    for pub in p.track_publications.values()
                )
                if has_avatar_video:
                    avatar_ready = True
                    break
                await asyncio.sleep(0.1)
            if avatar_ready:
                await asyncio.sleep(0.35)
                logger.info("Remote avatar video track confirmed ready.")
            else:
                logger.warning(
                    "Avatar participant did not publish video within 6.5s; restoring direct voice output."
                )
        except Exception as exc:
            logger.error("Avatar session failed to start; restoring direct voice output: %s", exc)

        if avatar_ready:
            # 사용자가 통화를 종료하거나 모드를 전환할 때 25초 리포트 업로드를 기다리지 않고 아바타 세션을 즉시 닫아 429 제한 방지
            avatar_closed = False

            def _on_participant_disconnected(participant: rtc.RemoteParticipant) -> None:
                nonlocal avatar_closed
                if avatar_closed or participant.identity == getattr(avatar, "avatar_identity", ""):
                    return
                avatar_closed = True

                async def _safe_close_avatar() -> None:
                    try:
                        await asyncio.wait_for(avatar.aclose(), timeout=3.0)
                    except Exception:
                        pass

                asyncio.create_task(_safe_close_avatar())

            ctx.room.on("participant_disconnected", _on_participant_disconnected)
        else:
            if orig_audio_tail is not None:
                try:
                    session.output.replace_audio_tail(orig_audio_tail)
                except Exception as restore_exc:
                    logger.warning("Failed to restore orig_audio_tail: %s", restore_exc)
            try:
                await asyncio.wait_for(avatar.aclose(), timeout=3.0)
            except Exception:
                pass

    # 초기 리포트 상태 프론트엔드 동기화
    await santa_agent.publish_report_to_frontend()

    # 5. 통화 연결 직후 산타가 먼저 반갑게 첫인사 (느낌표 남발 없이 차분하고 일정한 속도로 1~2문장 발화)
    is_generic_name = note.childName in ("착한 어린이", "우리 아이", "아이", "")
    if is_generic_name:
        opening_instructions = (
            "방금 영상 통화가 연결되었습니다. "
            "'호호호, 안녕, 북극 산타 마을에서 산타할아버지가 전화했단다.'라고 차분하고 인자하게 인사한 뒤, "
            "'우리 멋진 친구 이름이 무엇인지 할아버지에게 알려줄래?'라고 "
            "1~2문장으로 다정하게 물어보세요."
        )
    elif note.stampsCollected >= 5:
        opening_instructions = (
            f"방금 영상 통화가 연결되었습니다. "
            f"'호호호, 우리 {note.childName} 어린이, 약속 별 도장 다섯 개를 전부 모았다고 요정들이 알려줬단다. 정말 기특하구나.'라며 "
            f"1~2문장으로 차분하고 따뜻하게 축하 인사를 건네세요."
        )
    elif note.previousCallCount >= 1:
        opening_instructions = (
            f"방금 '{note.childName}' 어린이와 다시 영상 통화가 연결되었습니다. "
            f"'호호호, 우리 {note.childName} 어린이, 또 만나서 반갑구나. 지난번에 할아버지랑 약속했던 {note.lastPromise or note.mission} 잘 지키고 있니?'라고 "
            f"1~2문장으로 차분하고 다정하게 첫인사를 건네세요."
        )
    else:
        opening_instructions = (
            f"방금 영상 통화가 연결되었습니다. "
            f"'호호호, 우리 {note.childName} 어린이 안녕, 북극 산타 마을에서 산타할아버지가 전화했단다.'라고 "
            f"차분하게 시작하고, 올해 '{note.praise}' 한 모습을 마법 수첩에서 봤다고 1~2문장으로 따뜻하게 첫인사를 건네세요."
        )

    await session.generate_reply(instructions=opening_instructions)
    last_activity_ts = asyncio.get_event_loop().time()

    # 6. 침묵 넛지 & 서버 측 maxDurationSec 강제 종료 가디언 (변조 클라이언트의 무제한 통화 방지)
    async def _hard_disconnect(reason: str) -> None:
        await santa_agent.publish_end_call(reason=reason)
        await asyncio.sleep(1.0)
        try:
            await session.aclose()
        except Exception:
            pass
        try:
            await ctx.room.disconnect()
        except Exception:
            pass

    async def _call_lifecycle_guardian() -> None:
        nonlocal nudge_sent
        call_started = asyncio.get_event_loop().time()
        wrapup_sent = False
        max_dur = note.maxDurationSec
        try:
            while ctx.room.connection_state == rtc.ConnectionState.CONN_CONNECTED:
                await asyncio.sleep(3.0)
                now = asyncio.get_event_loop().time()
                elapsed = now - call_started

                # 토큰에 실린 잔여 통화 시간(maxDurationSec)을 백엔드에서도 강제한다
                if max_dur > 0:
                    if not wrapup_sent and not hangup.farewell_requested and max_dur >= 30 and elapsed >= (max_dur - 12):
                        wrapup_sent = True
                        hangup.start_wrapup("balance_exhausted")
                        session.generate_reply(
                            instructions=(
                                f"통화 시간이 거의 끝났습니다. "
                                f"'우리 {note.childName}, 오늘 이야기 정말 즐거웠단다. 약속 꼭 지키고 다음에 또 만나자. {farewell_greeting(datetime.now(KST))}'라고 "
                                f"1문장으로 짧고 다정하게 작별 인사를 건네세요."
                            )
                        )
                    if elapsed >= (max_dur + 5):
                        logger.info("Enforcing maxDurationSec=%d hard disconnect (elapsed=%.1fs)", max_dur, elapsed)
                        hangup.sent = True
                        await _hard_disconnect(reason="balance_exhausted")
                        break

                if hangup.farewell_requested or hangup.sent:
                    continue

                if (
                    not nudge_sent
                    and child_turn_count == 0
                    and (now - last_activity_ts) >= 18.0
                    and elapsed < 65.0
                ):
                    nudge_sent = True
                    session.generate_reply(
                        instructions=(
                            f"아이가 부끄러워서 아직 말을 못 하고 있습니다. "
                            f"'산타할아버지 흰 수염이 신기해서 보고 있구나. 고개만 끄덕여도 할아버지는 다 보인단다.'라고 "
                            f"웃음소리 없이 1문장으로 차분하고 다정하게 긴장을 풀어주세요."
                        )
                    )

                # 사용자가 대화를 계속 이어가는 동안에는 잔여 시간 한도 안에서 길게 통화할 수 있도록 보장하고,
                # 통화 2분 경과 후 45초 이상 완전 침묵(무응답)이 지속될 때만 자연스럽게 마무리 인사를 건네고 종료합니다.
                if (
                    not wrapup_sent
                    and not hangup.farewell_requested
                    and elapsed >= 120.0
                    and (now - last_activity_ts) >= 45.0
                ):
                    wrapup_sent = True
                    hangup.start_wrapup("silence_wrapup", timeout_sec=15.0)
                    session.generate_reply(
                        instructions=(
                            f"이제 통화를 따뜻하게 마무리할 시간입니다. "
                            f"'앗, 요정 친구들이 루돌프 썰매 점검 시간이라고 부르는구나. 우리 {note.childName}, 약속 꼭 지키고 다음에 또 만나자. {farewell_greeting(datetime.now(KST))}'라고 "
                            f"1~2문장으로 다정하게 작별 인사를 건네세요."
                        )
                    )
                    break
        except asyncio.CancelledError:
            pass
        except Exception as exc:
            logger.debug("Lifecycle guardian stopped: %s", exc)

    asyncio.create_task(_call_lifecycle_guardian())


def _cleanup_stale_agent_workers() -> None:
    """새 워커를 시작하기 전에 이전에 남아 있던 좀비/중복 agent.py 워커 프로세스를 자동 정리합니다."""
    try:
        import psutil  # type: ignore

        current_proc = psutil.Process(os.getpid())
        ancestors = {p.pid for p in current_proc.parents()}
        for proc in psutil.process_iter(["pid", "name", "cmdline"]):
            pid = proc.info.get("pid")
            if not pid or pid == current_proc.pid or pid in ancestors:
                continue
            cmdline = " ".join(proc.info.get("cmdline") or []).lower()
            if "agent.py" in cmdline and ("dev" in cmdline or "start" in cmdline):
                logger.info("Terminating stale Santa agent worker process (PID=%s)", pid)
                proc.kill()
    except Exception:
        pass


def prewarm_process(proc: JobProcess) -> None:
    """워커 유휴 스레드/프로세스를 미리 초기화하여 콜드 스타트 지연과 SSL 오류를 방지합니다."""
    _configure_windows_ca_bundle()
    try:
        proc.userdata["vad"] = silero.VAD.load(min_silence_duration=0.50, min_speech_duration=0.15)
    except Exception:
        try:
            proc.userdata["vad"] = silero.VAD.load()
        except Exception:
            pass


if __name__ == "__main__":
    if os.name == "nt":
        _cleanup_stale_agent_workers()
    # 워커 스레드 풀 시작 전에 메인 스레드에서 livekit-rtc FfiClient + soxr 리샘플러를 1회 사전 초기화
    try:
        _r_quick = rtc.AudioResampler(48000, 16000, quality=rtc.AudioResamplerQuality.QUICK)
        _r_high = rtc.AudioResampler(48000, 16000, quality=rtc.AudioResamplerQuality.HIGH)
        del _r_quick, _r_high
    except Exception:
        pass
    worker_kwargs: dict[str, Any] = {
        "entrypoint_fnc": entrypoint,
        "prewarm_fnc": prewarm_process,
        "num_idle_processes": max(1, int(os.getenv("AGENT_IDLE_PROCESSES", "2"))),
        "initialize_process_timeout": 20.0,
    }
    if os.getenv("PORT"):
        try:
            worker_kwargs["port"] = int(os.environ["PORT"])
        except ValueError:
            pass
    cli.run_app(WorkerOptions(**worker_kwargs))
