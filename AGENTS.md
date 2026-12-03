# AGENTS.md — Santa Live Call MVP

실시간 WebRTC(`LiveKit`) 및 AI 아바타 파이프라인 기반의 **AI 산타할아버지 실시간 영상 통화 앱 (Santa Live Call MVP)** 프로젝트 지침서입니다.
서비스 기획·원가·BM은 [NOTION_SANTA_PLAN_AND_BM.md](./NOTION_SANTA_PLAN_AND_BM.md)를 참고하세요.

---

## 1. 시스템 아키텍처 (System Architecture)

```
[홈 (/)] 스토리 인트로 → 부모 게이트 → '비밀 산타 수첩' 시트
       │ (아이 이름, 나이 0~15, 칭찬할 일, 약속할 습관, 선물 힌트, 아바타 모드)
       │ + 이전 통화 기억(previousMemory: 통화 횟수, 지난 약속/선물, 칭찬 도장 수)
       ▼
[Next.js API Route (/api/connection-details)]
       │ LiveKit AccessToken 발급 (Participant Metadata JSON + Attributes)
       │ LiveKit 키 미설정 시 demoMode 응답 → 프론트 단독 데모 대화로 동작
       ▼
[LiveKit Cloud Room] ◄──── WebRTC (Video/Audio/DataChannel) ────► [프론트엔드 (/call)]
       │                                                                │ 통화 종료 시 리포트 저장
       ▼                                                                ▼
[Python LiveKit Agent (backend/agent.py)]                     [산타의 비밀 리포트 (/report)]
  ├─ VAD: Silero (prewarm 프로세스에서 미리 로드)               - 감지된 희망 선물 + 쿠팡 검색 링크
  ├─ STT: Deepgram nova-2 (ko, 아이 이름·선물 키워드 부스팅)     - 대화 요약, 약속, 산타 코멘트, 대화록
  ├─ LLM: Google Gemini (기본 gemini-3.5-flash-lite)             - 하이라이트 녹화 영상 다운로드
  ├─ TTS: ElevenLabs (기본 eleven_v3_conversational)
  └─ AvatarFactory (노트의 avatarProvider > AVATAR_PROVIDER 환경변수)
       ├─ anam (기본) / simli / hybrid / loop   ← 프론트 UI에서 선택 가능
       └─ lemonslice / heygen(LiveAvatar)       ← 백엔드에서만 지원 (UI 미노출)
```

---

## 2. 모노레포 폴더 구조 (Directory Structure)

```text
santa/
├── AGENTS.md                       # 프로젝트 아키텍처 및 에이전트 개발 지침
├── CLAUDE.md                       # @AGENTS.md 참조 파일
├── NOTION_SANTA_PLAN_AND_BM.md     # 서비스 기획서, 원가 분석, BM 문서
├── .agents/skills/                 # 설치된 UI 스킬 (impeccable, ui-ux-pro-max)
├── backend/                        # Python 3.11+ LiveKit Agent 서버 (단일 파일)
│   ├── agent.py                    # 산타 에이전트, 프롬프트 생성기, 아바타 팩토리, 통화 수명 관리
│   ├── pyproject.toml / requirements.txt
│   ├── .env.example                # 백엔드 환경변수 템플릿
│   └── combined_cacert.pem         # (자동 생성, 미추적) Windows 루트 인증서 + certifi 번들
└── frontend/                       # Next.js 15 (App Router) + React 19 + TypeScript + Tailwind CSS 3
    ├── .env.local.example
    ├── public/
    │   ├── audio/                  # 캐럴 BGM, 산타 음성 튜닝 전/후 샘플
    │   ├── images/                 # 산타 스테이지·포트레이트·리포트 엠블럼·스토리 일러스트
    │   └── videos/                 # loop/hybrid 모드용 산타 모션 루프 (listening/nodding/talking/laughing)
    └── src/
        ├── app/
        │   ├── layout.tsx                      # SantaSessionProvider 루트 레이아웃
        │   ├── page.tsx                        # 홈: 스토리 인트로, 비밀 수첩 시트, 아바타 모드·음성 실험실, 도장판
        │   ├── setup/page.tsx                  # `/?setup=1`로 리다이렉트만 수행 (입력 UI는 홈 시트에 있음)
        │   ├── call/page.tsx                   # 발신 대기 + 통화 + PIP + 모션 루프 + 마법 효과 + 하이라이트 녹화
        │   ├── report/page.tsx                 # 통화 종료 후 비밀 리포트 화면
        │   └── api/
        │       ├── connection-details/route.ts # LiveKit Token & 메타데이터 발급
        │       ├── report-summary/route.ts     # 대화록 → Gemini 구조화 요약 (현재 호출하는 곳 없음)
        │       └── vision-comment/route.ts     # 카메라 스냅샷 → 산타 칭찬 멘트 (현재 호출하는 곳 없음)
        ├── components/
        │   ├── SantaStoryIntro.tsx             # 첫 진입 3막 동화 온보딩 + 노트 입력 위저드
        │   ├── ParentGateModal.tsx             # 부모 확인 게이트 (sessionStorage로 잠금 해제 유지)
        │   ├── HabitStampModal.tsx             # 칭찬 별 도장판 (5개 목표)
        │   └── NorthPoleBackdrop.tsx           # 북극 배경 연출
        ├── context/
        │   └── SantaSessionContext.tsx         # 다자녀 프로필, 노트, 도장, 통화 기록(최근 10개), 녹화 URL
        ├── types/
        │   └── santa.ts                        # SecretSantaNote, SantaAvatarMode, SantaReportData 등
        └── utils/
            └── certificateGenerator.ts         # 착한 어린이 인증서 이미지 생성 (현재 import하는 곳 없음)
```

상태는 서버 DB 없이 브라우저 `localStorage`(프로필·리포트)와 `sessionStorage`(부모 게이트)에만 저장됩니다.

---

## 3. 핵심 요구사항 및 가드레일 (Guardrails)

1. **동적 시스템 프롬프트 주입 (Dynamic Prompt Injection)**
   - 홈의 비밀 수첩에서 입력한 `childName`, `childAge`, `praise`, `mission`, `giftHint`, `avatarProvider`와 `previousMemory`를 `/api/connection-details`가 Participant Metadata(JSON)와 Attributes(문자열) 양쪽에 담아 토큰을 발급합니다.
   - `agent.py`의 `SecretSantaNote.from_raw()`가 메타데이터를 파싱하고 Attributes로 덮어쓴 뒤, `build_santa_system_prompt()`로 산타 프롬프트를 만듭니다.
   - 나이(0~15)에 따라 영유아(≤4) / 유치원(≤7) / 초등 이상 말투 가이드가 달라지고, 이전 통화가 있으면 '에피소드 메모리' 섹션(지난 약속, 지난 선물, 도장 수)이 추가됩니다.

2. **동심 파괴 방지 및 대화 규칙 (Child-Safe Persona)**
   - 중후하고 인자한 할아버지 말투를 유지하되, **"호호호/허허허"는 첫인사나 크게 칭찬할 때만** 씁니다. 매 턴 웃음소리로 시작하지 않습니다.
   - 한 번에 **1~2문장, 최대 65자 이내**로 답합니다. 물결표(~)와 과도한 느낌표는 쓰지 않고, 숫자는 한글 발음으로 적습니다 (TTS 톤 안정화 목적).
   - *"산타 진짜 있어요?"* 같은 의심 질문에는 AI임을 인정하지 않고 루돌프·요정 등 북극 마을 이야기로 넘어갑니다.
   - 통화 연결 직후 `session.generate_reply`로 산타가 먼저 인사합니다. 인사 문구는 이름 미입력 / 도장 5개 달성 / 재통화 / 첫 통화에 따라 달라집니다.
   - 통화 중 LLM은 도구(function tool)를 호출하지 않고 대사만 생성합니다. 선물 기록과 마법 효과는 백그라운드 로직이 처리합니다.

3. **아바타 프로바이더 팩토리 패턴 (Avatar Factory)**
   - 모드 우선순위는 노트의 `avatarProvider` → 환경변수 `AVATAR_PROVIDER` → `anam` 순입니다.
   - `anam`: Anam 실사 아바타 (기본). `simli`: Simli 저가 립싱크 (키 없으면 Anam으로 폴백). `hybrid`: 프론트 모션 루프로 즉시 시작 후 Anam(없으면 Simli) 영상으로 전환. `loop`: 외부 아바타 API를 쓰지 않고 프론트 모션 루프 영상만 사용 (아바타 비용 0원). `lemonslice` / `heygen`: 백엔드만 지원.
   - 아바타 키가 없거나 `avatar.start()`가 10초 안에 끝나지 않거나, 6.5초 안에 영상 트랙이 올라오지 않으면 원래 오디오 출력으로 되돌려 **음성만으로 통화가 계속**되어야 합니다 (Graceful fallback).
   - LiveKit 키가 없으면 프론트가 `demoMode`로 동작하며, 미리 정한 산타 답변과 마법 효과로 UI 흐름을 테스트할 수 있습니다.

4. **백그라운드 선물 키워드 추출 및 리포트 연동**
   - 아이의 최종 STT 결과와 텍스트 채팅에서 `GIFT_CANDIDATE_KEYWORDS` 목록과 "~받고 싶어 / 갖고 싶어 / 사 주세요" 정규식으로 선물을 뽑아 `santa-report` 토픽으로 전송합니다. LLM 호출 없이 즉시 처리합니다.
   - 통화 종료 시 프론트가 감지된 선물·대화록으로 리포트를 만들어 현재 프로필의 통화 기록에 저장하고 `/report`로 이동합니다.

5. **통화 수명 관리 (Call Lifecycle)**
   - 스피커폰 메아리 차단: 최근 14초간 산타 발화와 2글자 단위로 62% 이상 겹치는 아이 STT는 무시합니다 (`is_self_echo`).
   - 작별 인사 감지: 아이가 작별 키워드를 말하면 산타가 마무리 인사를 하고, 그 발화가 끝나면 1.4초 뒤 `santa-end-call`을 보냅니다. 응답이 없으면 15초 뒤 강제로 끊습니다.
   - 아이가 한 번도 말하지 않은 채 18초가 지나면 1회 긴장을 풀어주는 말을 건넵니다. 통화 2분 이후 45초 이상 아무 말이 없으면 썰매 종 효과와 함께 작별 인사로 마무리합니다. 대화가 이어지는 동안에는 시간 제한이 없습니다.

### DataChannel 토픽

| 토픽 | 방향 | 내용 |
|---|---|---|
| `santa-report` | 백엔드 → 프론트 | 리포트 JSON (`detectedGifts`, `conversationSummary`, `missionPromise`, `santaComment`) |
| `santa-transcript` | 백엔드 → 프론트 | `{speaker, text, isFinal?}` 실시간 자막·대화록 (아이 중간 결과 포함) |
| `santa-magic-fx` | 백엔드 → 프론트 | `{effect, message}` 마법 효과 (`snow`, `stamp`, `rudolph`, `gift`, `sleigh_bell`) |
| `santa-end-call` | 백엔드 → 프론트 | `{reason}` 자동 통화 종료 신호 |
| `child-chat` | 프론트 → 백엔드 | 아이 텍스트 입력 → 산타 응답 생성 |
| `parent-whisper` | 프론트 → 백엔드 | 부모의 비밀 연출 지시 (백엔드만 처리, 현재 프론트에서 보내는 곳 없음) |
| `santa-vision-speak` | 프론트 → 백엔드 | 카메라 관찰 내용을 산타 대사로 (백엔드만 처리, 현재 프론트에서 보내는 곳 없음) |

---

## 4. 환경변수 (Environment Variables)

- **Backend (`backend/.env`):** `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` (livekit-agents 기본), `DEEPGRAM_API_KEY`, `GOOGLE_API_KEY`, `GEMINI_MODEL`, `ELEVENLABS_API_KEY`(또는 `ELEVEN_API_KEY`), `ELEVENLABS_VOICE_ID`, `ELEVENLABS_MODEL`, `AVATAR_PROVIDER`, `ANAM_API_KEY`, `ANAM_AVATAR_ID`, `SIMLI_API_KEY`, `SIMLI_FACE_ID`, `LEMONSLICE_API_KEY`, `LEMONSLICE_AVATAR_ID`, `LEMONSLICE_AGENT_IMAGE_URL`, `LIVEAVATAR_API_KEY`(또는 `HEYGEN_API_KEY`), `LIVEAVATAR_AVATAR_ID`
- **Frontend (`frontend/.env.local`):** `LIVEKIT_URL`(또는 `NEXT_PUBLIC_LIVEKIT_URL`), `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `GOOGLE_API_KEY`(또는 `GEMINI_API_KEY`), `GEMINI_MODEL`
- 값이 `your_`로 시작하면 미설정으로 간주하고 폴백합니다.

## 5. 실행 (Run)

```bash
# 백엔드 (시작 시 이전 agent.py 워커 프로세스를 자동 종료함)
cd backend && python agent.py dev

# 프론트엔드 (http://localhost:3000)
cd frontend && npm run dev
```

- `agent.py`는 import 시점에 Windows 루트 인증서를 모아 `combined_cacert.pem`을 만들고 `ssl.create_default_context`를 전역으로 교체합니다 (사내망 SSL 오류 우회). 배포 환경에서 수정할 때 유의하세요.
- 테스트 코드는 아직 없습니다. 최소한 `npm run build`(프론트)와 `python -m py_compile agent.py`(백엔드)로 확인합니다.

---

## 6. 코딩 컨벤션 (Coding Conventions)

- **Backend (Python 3.11+):**
  - `livekit-agents` 1.x의 `Agent`, `AgentSession`, `turn_handling` 설정 패턴을 따릅니다.
  - LiveKit 플러그인은 반드시 파일 최상단(메인 스레드)에서 import해야 워커에 등록됩니다.
  - 타입 힌트(`typing`, `dataclasses`)와 `logging`을 사용합니다.
- **Frontend (Next.js 15 + TypeScript):**
  - 모바일 9:16 세로형 화면을 최우선으로 하는 WebView 호환 레이아웃으로 만듭니다.
  - 아바타 비디오 트랙이 수신되면 부드러운 **Cross-fade(`opacity` 트랜지션)**로 전환합니다.
  - 모바일 자동재생 제한 때문에 오디오 재생·AudioContext resume은 사용자 탭 제스처 안에서 시작합니다.

## 7. 알려진 이슈 (Known Issues)

- `report-summary`, `vision-comment` API와 `certificateGenerator.ts`는 구현돼 있지만 호출하는 곳이 없습니다.
- `agent.py`의 `record_child_gift_wish`, `trigger_santa_magic`에는 `@function_tool`이 없어 LLM이 호출할 수 없습니다 (도구 호출 금지 규칙과 일치하지만 사실상 쓰이지 않는 코드).
- 홈의 예약 전화가 `/call?incoming=N`으로 이동하지만 `/call`은 `incoming` 파라미터를 읽지 않습니다.
- `requirements.txt`·`pyproject.toml`에 `agent.py`가 쓰는 `psutil`, `certifi`가 빠져 있고, `pyproject.toml`에는 `livekit-plugins-simli`도 없습니다.
- `/api/connection-details`에 인증이 없어 누구나 토큰을 발급받을 수 있습니다.
