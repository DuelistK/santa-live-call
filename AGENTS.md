# AGENTS.md — Santa Live Call MVP

실시간 WebRTC(`LiveKit`) 및 AI 아바타 파이프라인 기반의 **AI 산타할아버지 실시간 영상 통화 앱 (Santa Live Call MVP)** 프로젝트 지침서입니다.
서비스 기획·원가·BM은 [NOTION_SANTA_PLAN_AND_BM.md](./NOTION_SANTA_PLAN_AND_BM.md)를 참고하세요.
DB 전환 기록은 [IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md), 상용 출시 점검표는 [PRODUCTION_READINESS.md](./PRODUCTION_READINESS.md), 결제·Supabase 연동 방법은 `docs/`를 참고하세요.

---

## 1. 시스템 아키텍처 (System Architecture)

```
[홈 (/)] 스토리 인트로 → 부모 게이트 → '비밀 산타 수첩' 시트
       │ (아이 이름, 나이 0~15, 칭찬할 일, 약속할 습관, 선물 힌트, 아바타 모드)
       │ + 이전 통화 기억(previousMemory: 통화 횟수, 지난 약속/선물, 칭찬 도장 수)
       ▼
[Next.js API Route (/api/connection-details)]
       │ HMAC 세션 쿠키로 사용자 식별 → authorizeCallSession()
       │   (잔여 통화 시간 10초 미만이면 402, 진행 중 통화가 있으면 409, 통과 시 call_sessions 행 생성)
       │ LiveKit AccessToken 발급 (Participant Metadata JSON + Attributes)
       │ LiveKit 키 미설정 시 demoMode 응답 → 프론트 단독 데모 대화로 동작
       ▼
[LiveKit Cloud Room] ◄──── WebRTC (Video/Audio/DataChannel) ────► [프론트엔드 (/call)]
       │                                                                │ 통화 중 하트비트·시간 정산 (/api/call-sessions/[id]/event)
       │                                                                │ 통화 종료 시 리포트 저장
       ▼                                                                ▼
[Python LiveKit Agent (backend/agent.py)]                     [산타의 비밀 리포트 (/report)]
  ├─ VAD: Silero (prewarm 프로세스에서 미리 로드)               - 감지된 희망 선물 + 쿠팡 검색 링크
  ├─ STT: Deepgram nova-2 (ko, 아이 이름·선물 키워드 부스팅)     - 대화 요약, 약속, 산타 코멘트, 대화록
  ├─ LLM: LLM_PROVIDER (deepseek | openai | gemini)              - 하이라이트 녹화 영상 다운로드
  │       키가 없으면 Gemini(기본 gemini-3.5-flash-lite)로 폴백
  ├─ TTS: ElevenLabs (기본 eleven_v4_turbo)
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
├── IMPLEMENTATION_PLAN.md          # SQLite → Supabase PostgreSQL 전환 계획 및 진행 기록
├── PRODUCTION_READINESS.md         # 상용 출시 점검표 (완료 항목, 남은 P0~P2 작업)
├── docs/
│   ├── PAYMENT_INTEGRATION_GUIDE.md  # PG / Apple IAP / Google Play 결제 연동 가이드
│   ├── SUPABASE_INTEGRATION_GUIDE.md # Supabase 연결·마이그레이션·RLS 운영 가이드
│   ├── AUTH_SETUP_GUIDE.md         # 보호자 로그인(이메일·구글·카카오) Supabase Auth 설정 가이드
│   └── PG_LAUNCH_GUIDE.md          # 토스 PG 신청부터 실결제 오픈까지 순서, 운영 환경변수(사업자 정보·라이브 스위치)
├── .agents/skills/                 # 설치된 UI 스킬 (impeccable, ui-ux-pro-max)
├── backend/                        # Python 3.11+ LiveKit Agent 서버 (단일 파일)
│   ├── test_agent_rules.py         # 종료 판단·메아리·날짜·안전 규칙 예문 테스트 (python -m unittest test_agent_rules)
│   ├── agent.py                    # 산타 에이전트, 프롬프트 생성기, 아바타 팩토리, 통화 수명 관리
│   ├── pyproject.toml / requirements.txt
│   ├── .env.example                # 백엔드 환경변수 템플릿
│   └── combined_cacert.pem         # (자동 생성, 미추적) Windows 루트 인증서 + certifi 번들
└── frontend/                       # Next.js 15 (App Router) + React 19 + TypeScript + Tailwind CSS 3
    ├── .env.local.example
    ├── db/migrations/
    │   ├── 001_commerce_schema.sql     # 이전 SQLite 스키마 (SQLite → PostgreSQL 이전 검증용으로만 사용)
    │   └── postgres/
    │       ├── 001_postgres_commerce_schema.sql  # 15개 테이블, CHECK(>=0)·UNIQUE 제약
    │       ├── 002_supabase_rls_security.sql     # 전 테이블 RLS + anon/authenticated 권한 회수
    │       ├── 003_seed_default_products.sql     # 기본 상품 6종 시드
    │       ├── 004_user_auth_identity.sql        # users.auth_user_id(Supabase Auth 계정 연결) + 유니크 인덱스
    │       ├── 005_launch_price_lineup.sql       # 크리스마스 출시 가격표: 일회성 5분 5,900 · 10분 9,900 · 30분 23,900원 (10분·30분은 프리미엄 특전, 3회권·15분권·시즌 패스 판매 중지)
    │       ├── 006_upsell_30m_validity.sql       # 30분권 판매 유도: 10분권 유효기간 90일(30분권 180일), 30분권 '매일 산타와 통화' 문구
    │       ├── 007_trim_10m_features.sql         # 10분권 혜택 문구에서 상점 상단과 겹치는 '연결 실패 시 차감 없음' 제거
    │       ├── 008_trim_5m_features.sql          # 5분권 혜택 문구의 겹치는 차감 안내 2줄 제거
    │       ├── 009_paid_letters.sql              # 산타 편지 유료화: 이용권별 편지 횟수(5분 1·10분 2·30분 3통)·편지지 등급 컬럼
    │       ├── 010_funnel_daily.sql              # 가입·결제 흐름 단계별 하루 방문 수 집계 (개인 식별 정보 없음)
    │       ├── 011_refund_terms_summary.sql      # 일회성 이용권 약관 요약 문구를 새 환불 정책(7일 후 90%)에 맞춤
    │       ├── 012_guardian_consents.sql         # 보호자 동의 기록 표 (동의 절차를 없애 지금은 쓰지 않음, 운영 DB에 적용돼 있어 남겨 둠)
    │       ├── 013_terms_agreements.sql          # 회원 이용약관 동의 기록 (약관 버전·만 19세 이상 보호자 확인·동의 경로·시각)
    │       └── 014_revoke_guest_welcome_trial.sql # 무료 체험 종료 전 비회원에게 준 체험 시간 회수 (회원·통화 중 제외, 원장에 admin_adjust 기록)
    ├── scripts/                        # `node`로 직접 실행 (package.json scripts에 미등록)
    │   ├── migrate-postgres.mjs              # 마이그레이션 적용 (DIRECT_URL, IPv4 환경은 Session Pooler 폴백)
    │   ├── migrate-sqlite-to-postgres.mjs    # 기존 SQLite 데이터 → PostgreSQL 이전 + 체크섬 검증
    │   ├── cleanup-test-data.mjs             # 합성 테스트 데이터 정리 (시드 상품은 보존)
    │   ├── test-commerce.mjs                 # 결제·이용권·구독·통화 차감·동시성·격리 회귀 테스트 (실행 중인 서버 필요)
    │   └── test-postgres-advanced.mjs        # DB 연결 실패·롤백·CHECK·RLS·SQLite 이전 심화 테스트
    ├── public/
    │   ├── audio/                  # 캐럴 BGM, 산타 음성 튜닝 전/후 샘플
    │   ├── images/                 # 산타 스테이지·포트레이트·리포트 엠블럼·스토리 일러스트
    │   └── videos/                 # loop/hybrid 모드용 산타 모션 루프 (listening/nodding/talking/laughing)
    └── src/
        ├── app/
        │   ├── layout.tsx                      # SantaSessionProvider 루트 레이아웃
        │   ├── page.tsx                        # 홈: 스토리 인트로, 비밀 수첩 시트, 아바타 모드·음성 실험실, 도장판, 12/24 '오늘 밤 산타가 먼저 거는 전화' 예약 카드(개발 환경은 ?eveAt=로 미리보기)
        │   ├── setup/page.tsx                  # `/?setup=1`로 리다이렉트만 수행 (입력 UI는 홈 시트에 있음)
        │   ├── login/page.tsx                  # 보호자 로그인·회원가입 (카카오 · 구글 · 이메일), 이메일 가입 탭에 만 19세 이상 보호자 확인·이용약관 동의
        │   ├── login/terms/page.tsx            # 소셜 가입 직후나 동의 기록이 없는 기존 회원이 한 번만 거치는 약관 확인 화면
        │   ├── auth/{oauth,callback,confirm}/  # 소셜 로그인 시작 · OAuth 콜백 · 가입 인증 메일 확인 (route handler)
        │   ├── call/page.tsx                   # 발신 대기(또는 ?incoming=초 / ?incomingAt=시각 예약 수신 전화, 대기 중 화면 꺼짐 방지) + 통화 + PIP + 모션 루프 + 마법 효과 + 하이라이트 녹화
        │   ├── report/page.tsx                 # 통화 종료 후 비밀 리포트 화면
        │   ├── letters/page.tsx                # 하단 탭 2: 산타 편지 작성·답장·보관함 (남은 편지 수, 0통이면 잠금, 편지지 등급별 잠금, 답장 산타 목소리로 듣기)
        │   ├── tracker/page.tsx                # 하단 탭 3: 산타 썰매 추적 레이더·이브 준비 체크리스트 (프리미엄은 이브에 EveSpecialTracker)
        │   ├── memories/page.tsx               # 하단 탭 4: 통화 기록·리포트·하이라이트 영상·편지·착한 어린이 임명장
        │   ├── store/                          # 보호자용 스토어
        │   │   ├── page.tsx                    # 이용권·정기 구독·시즌 패스 상품 목록
        │   │   ├── checkout/page.tsx           # 주문 생성 → 결제 승인
        │   │   └── account/page.tsx            # 잔여 시간·구매 내역·환불·구독 해지·구매 복원
        │   ├── admin/page.tsx                  # 관리자 콘솔 (상품·가격, 이용권, 결제·환불, 통화 원가, 동시 통화 수, 가입·결제 흐름, 감사 로그)
        │   ├── legal/page.tsx                  # 이용약관·개인정보처리방침(본문은 목적 중심·업체명 없음, 법정 공개 업체는 '업체 상세보기'의 DOMESTIC_PROCESSORS·OVERSEAS_TRANSFERS)·환불 정책
        │   └── api/
        │       ├── auth/{email,session,logout,test-login,terms}/ # 이메일 로그인·가입, 로그인 상태(약관 동의 여부 포함), 로그아웃, 비운영 전용 테스트 로그인, 약관 동의 기록
        │       ├── connection-details/route.ts # 통화 권한 확인(authorizeCallSession) 후 LiveKit Token & 메타데이터 발급
        │       ├── call-sessions/[id]/event/   # connected / conversation_started / heartbeat / failed / end 이벤트로 통화 시간 정산
        │       ├── commerce/{me,products}/     # 내 잔여 시간·권한·구매 요약, 판매 상품 목록
        │       ├── payments/                   # orders, confirm, refund, restore, subscriptions/[id], webhook/[provider]
        │       ├── letters/route.ts            # 산타 편지 저장·조회 (회원 전용, 편지 1통 차감, 편지지 등급 확인, DeepSeek AI 답장·실패 시 고정 문장)
        │       ├── letters/[id]/voice/route.ts # 편지 답장을 ElevenLabs 산타 목소리 mp3로 흘려보냄 (편지 주인만, 보호자 동의 필요, 브라우저 1년 캐시)
        │       ├── advent/route.ts             # 어드벤트 캘린더(12/1~12/25) 수령 기록
        │       ├── funnel/route.ts             # 가입·결제 흐름 단계 수 +1 (브라우저당 하루 1회, 사용자 생성 없음)
        │       ├── admin/{auth,overview,products}/ # 관리자 인증(ADMIN_ACCESS_KEY)·현황·상품 관리
        │       ├── health/db/route.ts          # DB 연결 헬스체크
        ├── components/
        │   ├── BottomTabNav.tsx                # 하단 4탭 내비게이션: 홈 · 산타 편지 · 산타 추적 · 추억
        │   ├── FunnelTracker.tsx               # 화면 이동을 보고 이탈 측정 단계를 브라우저당 하루 한 번 서버에 알림 (레이아웃에 장착)
        │   ├── EveSpecialTracker.tsx           # 시즌 패스 혜택: 12/24~25 프리미엄 회원 전용 이브 실시간 썰매 추적 (개발 환경은 ?eveAt=로 미리보기)
        │   ├── BusinessFooter.tsx              # 사업자 정보·정책 링크 (모바일은 각 화면 맨 아래, PC는 앱 프레임 바깥 아래, /call·/admin 제외)
        │   ├── SantaStoryIntro.tsx             # 첫 진입 3막 동화 온보딩 + 노트 입력 위저드
        │   ├── ParentGateModal.tsx             # 부모 확인 게이트 (sessionStorage로 잠금 해제 유지)
        │   ├── HabitStampModal.tsx             # 칭찬 별 도장판 (5개 목표)
        │   ├── NorthPoleBackdrop.tsx           # 북극 배경 연출
        │   └── WaxSealStamp.tsx                # 비밀 수첩 봉인 화면의 밀랍 도장 (아이 이름 첫 글자, 북극 우체국 소인 링, 금빛 가루)
        ├── context/
        │   ├── SantaSessionContext.tsx         # 다자녀 프로필, 노트, 도장, 통화 기록(최근 10개), 녹화 URL
        │   └── BusinessInfoContext.tsx         # 레이아웃이 내려 준 사업자 정보를 클라이언트 화면에 전달
        ├── lib/
        │   ├── db/index.ts                     # postgres.js(Supavisor, prepare:false) / 개발·테스트용 PGlite DB 계층, 트랜잭션·행 잠금 헬퍼
        │   ├── auth.ts                         # HMAC 서명 HttpOnly 세션 쿠키(santa_uid_session), 회원 계정 연결·결제 회원 확인, 관리자 인증, 로그 마스킹
        │   ├── supabaseAuth.ts                 # 서버 전용 Supabase Auth 클라이언트, 로그인 완료 처리
        │   ├── features.ts                     # 노출 스위치 (SHOW_SUBSCRIPTIONS=false: 정기 구독 상품·안내를 숨기고 서버도 구독 주문을 거절)
        │   ├── season.ts                       # 크리스마스 전후 판단 (이브 특전 사용 가능 여부, 12/26~1/31), 개발용 ?eveAt= 미리보기
        │   ├── seasonalProduct.ts              # 이브 특전을 쓸 수 없는 시기에 공개 상품 API 문구에서 이브 표현 제거 (DB 값은 유지)
        │   ├── funnel.ts                       # 이탈 측정 화면 단계 목록과 KST 날짜 계산 (브라우저·서버 공용)
        │   ├── businessInfo.ts                 # 사업자 정보를 BUSINESS_* 환경변수에서 읽음 (실제 값은 저장소에 두지 않음)
        │   └── payments/
        │       ├── service.ts                  # 주문·결제 승인·웹훅·환불·구독·통화 권한/정산·관리자 기능 (커머스 로직 대부분)
        │       ├── policy.ts                   # 플랫폼·국가별 결제 정책, 운영 환경 Mock 결제 차단
        │       ├── types.ts                    # 결제 프로바이더 인터페이스
        │       └── providers/                  # mock(개발용), pg(토스페이먼츠 결제창형), appleIap / googlePlay(미구현 스텁)
        ├── types/
        │   ├── santa.ts                        # SecretSantaNote, SantaAvatarMode, SantaReportData 등
        │   └── commerce.ts                     # 상품·결제·구독·권한·사용량 원장·통화 세션·감사 로그 타입
        └── utils/
            ├── certificateGenerator.ts         # 착한 어린이 임명장 이미지 생성 (memories 화면에서 사용)
            └── shareHighlightVideo.ts          # 하이라이트 영상 휴대폰 공유창 보내기, 안 되면 다운로드 (리포트·추억 화면)
```

상태 저장 위치는 두 갈래입니다.
- **브라우저:** `localStorage`(아이 프로필·노트·도장·통화 리포트)와 `sessionStorage`(부모 게이트).
- **Supabase PostgreSQL (서버 API 경유만):** 사용자, 상품, 주문·결제·환불, 구독, 권한, 통화 시간 잔액·원장, 통화 세션, 산타 편지, 어드벤트 수령, 관리자 감사 로그 (`001_postgres_commerce_schema.sql`의 15개 테이블).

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
   - 통화에서도 선물을 주겠다고 약속하지 않고, 슬프거나 무서운 이야기는 믿을 수 있는 어른에게 말하도록 권하며, 주소·전화번호·학교를 묻지 않습니다. 프롬프트에 한국 날짜와 시기 안내(`build_season_guidance`)를 넣어 크리스마스가 지난 뒤에는 새해 인사로 바뀝니다.
   - 통화 연결 직후 `session.generate_reply`로 산타가 먼저 인사합니다. 인사 문구는 이름 미입력 / 도장 5개 달성 / 재통화 / 첫 통화에 따라 달라집니다.
   - 통화 중 LLM은 도구(function tool)를 호출하지 않고 대사만 생성합니다. 선물 기록과 마법 효과는 백그라운드 로직이 처리합니다.

3. **아바타 프로바이더 팩토리 패턴 (Avatar Factory)**
   - 모드 우선순위는 노트의 `avatarProvider` → 환경변수 `AVATAR_PROVIDER` → `anam` 순입니다.
   - `anam`: Anam 실사 아바타 (기본). `simli`: Simli 저가 립싱크 (키 없으면 Anam으로 폴백). `hybrid`: 프론트 모션 루프로 즉시 시작 후 Anam(없으면 Simli) 영상으로 전환. `loop`: 외부 아바타 API를 쓰지 않고 프론트 모션 루프 영상만 사용 (아바타 비용 0원). `lemonslice` / `heygen`: 백엔드만 지원.
   - 아바타 키가 없거나 `avatar.start()`가 10초 안에 끝나지 않거나, 6.5초 안에 영상 트랙이 올라오지 않으면 원래 오디오 출력으로 되돌려 **음성만으로 통화가 계속**되어야 합니다 (Graceful fallback).
   - LiveKit 키가 없으면 프론트가 `demoMode`로 동작하며, 미리 정한 산타 답변과 마법 효과로 UI 흐름을 테스트할 수 있습니다.

4. **백그라운드 선물 키워드 추출 및 리포트 연동**
   - 아이의 최종 STT 결과와 텍스트 채팅에서 `GIFT_CANDIDATE_KEYWORDS` 목록과 "~받고 싶어 / 갖고 싶어 / 사 주세요" 정규식으로 선물을 뽑아 `santa-report` 토픽으로 전송합니다. LLM 호출 없이 즉시 처리합니다.
   - 통화 종료 시 프론트가 감지된 선물·대화록으로 리포트를 만들어 현재 프로필의 통화 기록에 저장하고 `/report`로 이동합니다. 아이가 말하지 않은 선물이나 확인되지 않은 약속은 "대화에서 확인되지 않음"으로 보여 주고, 임명장·다음 통화 기억에는 확인된 약속(`promiseStatus: committed`)만 넘깁니다.

5. **통화 수명 관리 (Call Lifecycle)**
   - 스피커폰 메아리 차단: 산타가 말하는 동안(끝난 뒤 0.7초까지) 시작된 소리 중, 최근 14초간 산타 발화와 2글자 단위로 62% 이상 겹치는 STT만 무시합니다 (`is_self_echo`). 산타 말이 끝난 뒤의 대답은 질문을 그대로 따라 해도 버리지 않습니다.
   - 작별 인사 감지: 종료 판단은 `agent.py`의 `HangupPlanner`만 합니다 (화면은 `santa-end-call`을 받을 때만 끊음). 아이 말이 작별 인사로 끝나고 산타가 마무리 인사로 답하면 1.4초 뒤 끊고, 산타가 대화를 이어가면 취소합니다. 산타의 답이 없으면 15초 뒤 끊습니다.
   - 산타 미응답: 연결 뒤 20초(실시간 아바타 30초) 안에 산타 목소리가 없으면 0초로 정산하고(`santa_no_answer`) 다시 걸기 화면을 보여 주며 관리자에게 메일을 보냅니다.
   - 아이가 한 번도 말하지 않은 채 18초가 지나면 1회 긴장을 풀어주는 말을 건넵니다. 통화 2분 이후 45초 이상 아무 말이 없으면 썰매 종 효과와 함께 작별 인사로 마무리합니다. 대화 자체에는 시간 제한이 없고, 길이는 잔여 통화 시간(6번)으로만 제한됩니다.

6. **커머스·통화 과금 (Commerce & Call Metering)**
   - 무료 체험은 없습니다 (`WELCOME_TRIAL_SECONDS` 기본 0초). 쿠키만 지우면 체험을 무한히 다시 받는 남용과 체험 원가(계정당 약 600원) 때문입니다. 값을 넣으면 첫 로그인 때 계정당 한 번만 지급합니다 (`grantWelcomeTrialTx`, 멱등 키 `welcome:<userId>`). 비로그인 사용자가 시간 없이 통화를 시도하면 `LOGIN_REQUIRED_FOR_CALL`(402)로 로그인 안내를 받습니다. 무료 체험을 끄기 전(2026-12-08~09) 비회원이 받은 체험 시간은 014 마이그레이션으로 회수했습니다. 다만 실제 통화(LiveKit 키 설정 시)는 회원만 발급합니다 (아래 보호자 동의 참고).
   - **아이 정보 처리 근거:** 회원 가입·결제는 만 19세 이상 보호자만 하고(약관 제3조), 통화·편지의 아이 정보는 보호자와의 이용계약 이행(개인정보 보호법 제15조 제1항 제4호)으로 처리합니다. 별도 보호자 동의 절차는 두지 않습니다 (사용자 결정, 근거와 위험은 `context-notes.md`). 국외 이전도 처리방침 공개(제28조의8 제1항 제3호)로 진행하므로, 받은 정보를 학습에 쓰는 업체를 쓰면 안 됩니다. 실제 통화(LiveKit 설정 시)는 회원만 발급합니다.
   - 로그인 상태(`/api/auth/session`)·상품 목록(`/api/commerce/products`) 조회는 사용자를 만들지 않습니다 (`getExistingSessionUser`). 방문만으로 사용자 행이 쌓이지 않게 하기 위해서입니다.
   - **결제는 로그인한 회원만 합니다.** 구매한 시간을 기기가 아니라 계정에 보관하기 위해서입니다. 주문·결제 승인·환불·구매 복원·구독 해지 API는 비회원이면 401(`LOGIN_REQUIRED`)을 돌려줍니다 (`requireMember`).
   - **회원 가입 약관 동의:** 처음 가입할 때만 '만 19세 이상 보호자입니다'와 '서비스 이용약관 동의' 두 필수 항목을 받고, 개인정보처리방침은 열람 링크만 둡니다 (회원 정보는 이용계약 이행 근거라 별도 동의 없음, 마케팅을 하지 않아 광고 수신 동의 없음). 이메일 가입은 가입 탭에서 받아 Supabase 사용자 정보에 실었다가 가입 인증 후 기록하고, 카카오·구글 가입과 동의 기록이 없는 기존 회원은 로그인 직후 또는 결제 화면 진입 때 `/login/terms`를 한 번 거칩니다. 기록은 `terms_agreements`(계정·`TERMS_VERSION`마다 한 줄, 시각·경로)이고, 동의 기록이 없으면 주문·실제 통화 발급·편지 작성 API가 403 `TERMS_AGREEMENT_REQUIRED`를 돌려주고, 결제·통화·편지 화면은 `/login/terms`로 보낸 뒤 원래 화면으로 돌아옵니다 (가입 직후 약관 화면을 건너뛴 회원이 무료 체험 시간을 쓰는 것도 막음). 약관을 다시 동의받아야 할 만큼 바꾸면 `lib/terms.ts`의 `TERMS_VERSION`을 올립니다. 결제 화면에는 이용 기간·환불 조건을 보여 주고 '상품 정보와 환불 정책 확인, 결제 동의' 체크를 받습니다.
   - 로그인은 Supabase Auth(이메일·구글·카카오)를 서버에서만 호출해 신원을 확인하고, `linkAuthIdentity()`로 `users.auth_user_id`에 연결합니다. 세션의 기준은 계속 HMAC 쿠키입니다. 처음 로그인하면 현재 비로그인 사용자를 그대로 회원으로 바꾸고, 다른 기기에서 기존 계정으로 로그인하면 그 계정으로 전환합니다 (그 기기의 비로그인 사용 기록은 버림). 설정 방법은 `docs/AUTH_SETUP_GUIDE.md`, 결정 이유는 `context-notes.md`를 참고하세요.
   - PG 심사용 예외 로그인: `REVIEW_LOGIN_EMAIL`·`REVIEW_LOGIN_PASSWORD`가 둘 다 있으면 그 이메일은 Supabase를 거치지 않고 서버가 직접 확인해 `review:<email>` 계정으로 연결합니다. 운영에서도 켜지므로 심사가 끝나면 환경변수를 지웁니다.
   - 일회성 이용권은 5분 5,900원 · 10분 9,900원 · 30분 23,900원 3종이고, 상점은 3칸 카드로 보여 주며 '크리스마스 출시 특가' 표시와, 작은 이용권 여러 장보다 싼 금액(예: '10분권 3장보다 5,800원 절약', 실제 판매가끼리 비교)만 붙입니다. 유효기간은 5분·10분 90일, 30분 180일입니다. 10분·30분권은 `premium_content`라서 사면 오로라 편지지·이브 스페셜 산타 추적(프리미엄)이 같은 유효기간으로 열리고, 환불하면 함께 회수됩니다. 시즌 패스는 이 특전과 가격이 겹쳐 판매를 멈췄습니다 (이미 산 사람의 혜택은 유지). 실제로 판 적 없는 정가에 취소선을 긋는 할인 표시는 표시광고법상 허위 할인으로 볼 수 있어 쓰지 않습니다.
   - **산타 편지는 유료입니다.** 통화 이용권에 편지 횟수가 들어 있습니다 (5분권 1통 · 10분권 2통 · 30분권 3통, `products.grant_letter_count`). 편지지는 등급(`letter_theme_rank`)으로 엽니다: 클래식은 모든 편지, 황금 왁스실은 10분권 이상, 오로라 특급은 30분권. 편지 횟수·등급은 통화 이용권 행(`entitlements.remaining_letters`·`letter_theme_rank`)에 함께 기록해 유효기간·환불 회수를 같이 따르고, 쓸 때 만료가 빠른 이용권부터 1통씩 뺍니다 (`consumeLetterCreditTx`). 편지 사용분도 환불액 계산에 들어가며(아래 환불 규칙), 환불하면 남은 편지도 회수합니다. 편지 단독 상품은 없습니다. 편지 쓰기는 회원만 가능하고(비회원 401, 남은 편지 없음 402 `LETTER_CREDITS_REQUIRED`, 편지지 등급 부족 403 `LETTER_THEME_LOCKED`), 답장은 DeepSeek(`DEEPSEEK_MODEL`, 기본 `deepseek-flash`, 생각 모드 `thinking: disabled`)이 8초 안에 쓰고 실패하면 고정 문장으로 대신합니다. Gemini API는 약관상 18세 미만이 쓰는 앱에 쓸 수 없어 편지에 쓰지 않습니다.
   - 정기 구독(`subscription` 상품)은 지금 화면에서 숨겨 둡니다 (`lib/features.ts`의 `SHOW_SUBSCRIPTIONS`). 서버 API·DB 상품·관리자 콘솔은 그대로이며, 스위치를 `true`로 바꾸면 스토어 탭·비교 표·구독 관리·환불 정책 문구가 다시 보입니다.
   - 통화 시간은 서버가 잽니다. 프론트가 `call-sessions/[id]/event`로 `connected` → `conversation_started` → `heartbeat` → `end`(또는 `failed`)를 보내고, 남은 시간이 60초·30초일 때와 소진됐을 때 `warning`을 돌려줍니다.
   - 차감은 `conversation_started` 이후 시간만 합니다. 대화 시작 전에 끝나거나 연결에 실패하면 0초 차감입니다. 하트비트가 45초 넘게 끊긴 세션은 다음 통화 권한 확인 때 자동 정산됩니다.
   - **동시 통화 상한:** `MAX_CONCURRENT_CALLS`를 넣으면 서버 전체에서 그 수까지만 통화를 발급합니다. 넘으면 503 `SANTA_BUSY`로 응답하고, 통화 화면은 아이에게 '산타할아버지가 다른 친구와 통화 중이에요' 대기 화면을 보여 주며 20초마다 자동으로 다시 겁니다. 발급 후 60초 안에 연결되지 않은 세션과 하트비트가 45초 넘게 끊긴 세션은 세지 않고, 세고 발급하는 사이는 `pg_advisory_xact_lock`으로 한 줄로 세웁니다. 비어 있으면 제한하지 않으므로 Anam·ElevenLabs·LiveKit 등 요금제의 동시 접속 한도 중 가장 작은 값으로 맞춥니다. 관리자 콘솔 '통화·API원가' 탭 맨 위에 지금 통화 수와 상한이 보입니다.
   - **이탈 측정:** 레이아웃의 `FunnelTracker`가 방문·로그인 화면·상점·결제 화면·통화 화면을 브라우저당 하루 한 번 `/api/funnel`로 알리고 `funnel_daily`에 날짜·단계별 수만 쌓습니다 (사용자 ID·IP 저장 없음, 사용자 행 생성 없음). 회원 가입·주문·결제 완료·통화 시작·편지는 실제 데이터에서 그날 사용자 수로 셉니다. 관리자 콘솔 '가입·결제 흐름' 탭에서 오늘·어제·7일·14일과 방문 대비 비율을 봅니다.
   - **통화 품질 지표:** 관리자 콘솔 '통화·API원가' 탭에서 첫 목소리까지 걸린 시간, 1분 안에 끝난 비율, 산타 미응답 수, 종료 이유를 봅니다 (`getCallQualitySummary`). 종료 이유는 `user_hangup`·`santa_farewell`·`silence_wrapup`·`balance_exhausted`로 구분합니다.
   - 결제 승인·웹훅은 멱등 처리하고, 환불하면 지급했던 이용권을 회수합니다. 잔액은 `usage_ledger` 원장으로 다시 계산합니다 (`recomputeUserBalanceTx`).
   - 환불은 남은 이용분 비례입니다. 환불액은 결제 금액 × 남은 비율(통화 시간·통화 횟수·편지 중 가장 많이 쓴 쪽 기준)이고 1원 미만은 버립니다. 결제 승인 후 7일(청약철회 기간, `WITHDRAWAL_PERIOD_DAYS`)이 지나면 그 금액에서 위약금 10%(`LATE_REFUND_FEE_PERCENT`)를 뺍니다 (`lateFeeApplied`). 통화 중이면 거절(`REFUND_BLOCKED_CALL_IN_PROGRESS`). 관리자만 `fullRefund`로 위약금 없이 전액 환불할 수 있습니다.
   - 토스 상점관리자에서 직접 취소한 결제는 웹훅(`payment.cancelled`)으로 받아 취소 비율만큼 이용권을 회수합니다 (`syncExternalCancelTx`).
   - 토스 승인 전에 paymentKey를 payments 행(pending)으로 먼저 기록하고, 승인 응답을 놓친 주문은 구매 복원 때 `reconcilePendingPgOrders()`가 토스에 다시 조회해 맞춥니다.
   - 한 사용자의 하루(KST) 결제 합계는 5만원 미만입니다 (`DAILY_PURCHASE_LIMIT_KRW`, 초과 시 `PRODUCT_DAILY_LIMIT_EXCEEDED`).
   - 사업자 정보는 `BUSINESS_*` 환경변수로만 넣습니다. 정책·스토어 화면은 정적 페이지라 값을 바꾸면 다시 배포해야 합니다.

7. **DB·보안 가드레일 (Database & Security)**
   - DB는 Next.js 서버 API 라우트에서만 접근합니다. 브라우저에서 Supabase로 직접 붙지 않으며, 전 테이블 RLS와 anon/authenticated 권한 회수로 Data API 경로를 막아 둡니다.
   - 모든 API는 세션의 `user.id` 소유권과 `child_profile_id` 범위를 확인합니다. 다른 사용자 리소스는 404로 응답합니다.
   - Vercel 인스턴스가 일시정지된 동안 DB 소켓이 조용히 끊기면 쿼리가 영원히 멈출 수 있습니다. 또 Supavisor Transaction Pooler는 한 연결에 여러 쿼리를 몰아 보내면 응답을 잃으므로 `max_pipeline: 1`로 한 번에 한 쿼리만 보냅니다. 15초 넘게 쉰 연결은 쓰기 전에 새로 만들고, 쿼리 10초·트랜잭션 20초를 넘기면 연결을 버리고 503(`DB_TIMEOUT`)으로 응답합니다 (`trackPg`).
   - 잔액·주문·구독·통화 세션을 바꾸는 로직은 `runInTransaction()` 안에서 `lockUserForUpdate()` 등 `SELECT ... FOR UPDATE` 행 잠금으로 직렬화합니다 (서버리스 멀티 인스턴스 대비).
   - `NODE_ENV=production`에서 `DATABASE_URL`이 없으면 503(`DATABASE_URL_REQUIRED_IN_PRODUCTION`)으로 막고, 운영 환경에서는 Mock 결제·테스트 웹훅을 차단합니다. 로그에는 카드번호·비밀키·DB URL을 마스킹해서 남깁니다 (`sanitizeForStorageOrLog`).
   - 스키마를 바꿀 때는 `db/migrations/postgres/`에 새 번호의 마이그레이션 파일을 추가합니다. 기존 파일은 이미 원격 DB에 적용됐으므로 수정하지 않습니다.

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

- **Backend (`backend/.env`):** `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` (livekit-agents 기본), `DEEPGRAM_API_KEY`, `LLM_PROVIDER`(`deepseek` | `openai` | `gemini`), `DEEPSEEK_API_KEY`, `DEEPSEEK_MODEL`, `DEEPSEEK_BASE_URL`, `OPENAI_API_KEY`, `OPENAI_MODEL`, `GOOGLE_API_KEY`, `GEMINI_MODEL`, `ELEVENLABS_API_KEY`(또는 `ELEVEN_API_KEY`), `ELEVENLABS_VOICE_ID`, `ELEVENLABS_MODEL`, `AVATAR_PROVIDER`, `ANAM_API_KEY`, `ANAM_AVATAR_ID`, `SIMLI_API_KEY`, `SIMLI_FACE_ID`, `LEMONSLICE_API_KEY`, `LEMONSLICE_AVATAR_ID`, `LEMONSLICE_AGENT_IMAGE_URL`, `LIVEAVATAR_API_KEY`(또는 `HEYGEN_API_KEY`), `LIVEAVATAR_AVATAR_ID`
- **Frontend (`frontend/.env.local`):**
  - 통화·AI: `LIVEKIT_URL`(또는 `NEXT_PUBLIC_LIVEKIT_URL`), `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `DEEPSEEK_API_KEY`·`DEEPSEEK_MODEL`·`DEEPSEEK_BASE_URL`(편지 답장, 백엔드와 같은 이름), `ELEVENLABS_API_KEY`(또는 `ELEVEN_API_KEY`)·`ELEVENLABS_VOICE_ID`·`ELEVENLABS_MODEL`(편지 답장 음성, 백엔드와 같은 이름·기본값), `MAX_CONCURRENT_CALLS`(서버 전체 동시 통화 상한, 비우면 제한 없음)
  - DB: `DATABASE_URL`(Transaction Pooler `:6543`), `DIRECT_URL`(마이그레이션용 `:5432`), `PG_POOL_MAX`, `PG_CONNECT_TIMEOUT_SEC`, `PG_QUERY_TIMEOUT_MS`(기본 10000), `PG_TX_TIMEOUT_MS`(기본 20000), `PG_IDLE_RECYCLE_MS`(기본 15000), `PGSSLMODE`, `SANTA_AUTO_MIGRATE`(운영은 `false`), `SANTA_LOCAL_TEST_PGLITE`, `SANTA_PGLITE_DIR`
  - 인증·체험: `SANTA_SESSION_SECRET`(32바이트 이상), `ADMIN_ACCESS_KEY`, `WELCOME_TRIAL_SECONDS`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`(로그인용, `NEXT_PUBLIC_` 없이 서버 전용), `SUPABASE_SECRET_KEY`(운영 권장, `sb_secret_` 키가 있으면 anon 키 대신 쓰고 사용자 IP를 `sb-forwarded-for`로 전달), `REVIEW_LOGIN_EMAIL`·`REVIEW_LOGIN_PASSWORD`(PG 심사 기간에만)
  - 사업자 정보: `BUSINESS_NAME`, `BUSINESS_REPRESENTATIVE`, `BUSINESS_REGISTRATION_NUMBER`, `BUSINESS_ADDRESS`, `BUSINESS_MAIL_ORDER_REPORT`, `BUSINESS_PHONE`, `BUSINESS_EMAIL`, `BUSINESS_HOSTING_PROVIDER`, `BUSINESS_PRIVACY_OFFICER`, `BUSINESS_PRIVACY_OFFICER_EMAIL`, `BUSINESS_INFO_CHECK_URL`, `BUSINESS_SITE_URL` (값이 없는 줄은 화면에 표시하지 않음)
  - 결제: `DISABLE_MOCK_PAYMENT`, `MOCK_WEBHOOK_SECRET`, `PG_ENABLED`, `PG_CLIENT_KEY`(토스 `*_gck_`), `PG_SECRET_KEY`(토스 `*_gsk_`), `PG_LIVE_ENABLED`(라이브 키를 쓰려면 `true` 필수), `PG_API_BASE_URL`(기본 토스 API), `APPLE_IAP_*`, `GOOGLE_PLAY_*`
- 값이 `your_`로 시작하면 미설정으로 간주하고 폴백합니다.

## 5. 실행 (Run)

```bash
# 백엔드 (시작 시 이전 agent.py 워커 프로세스를 자동 종료함)
cd backend && python agent.py dev

# 프론트엔드 (http://localhost:3000)
cd frontend && npm run dev
```

- `agent.py`는 import 시점에 Windows 루트 인증서를 모아 `combined_cacert.pem`을 만들고 `ssl.create_default_context`를 전역으로 교체합니다 (사내망 SSL 오류 우회). 배포 환경에서 수정할 때 유의하세요.
- 프론트 `npm run dev`는 같은 이유로 `node --use-system-ca`로 Next를 띄웁니다 (OS 인증서 저장소 신뢰). 사내망에서 이 옵션이 없으면 Supabase Auth 요청이 `SELF_SIGNED_CERT_IN_CHAIN`으로 실패합니다. Node 24 이상(최소 22.15)이 필요합니다.
- `DATABASE_URL`이 없으면 개발 환경에서는 임베디드 PGlite로 동작합니다. 첫 DB 접근 때 미적용 마이그레이션을 자동 적용하며, Supabase 연결에서는 `SANTA_AUTO_MIGRATE=false`로 끌 수 있습니다 (운영 권장). 원격 Supabase에 직접 적용할 때는 `node --env-file=.env.local scripts/migrate-postgres.mjs`를 씁니다.
- 기본 확인은 `npm run build`(프론트)와 `python -m py_compile agent.py`·`python -m unittest test_agent_rules`(백엔드)입니다. 커머스·DB를 건드렸다면 `frontend/scripts/test-commerce.mjs`(서버를 띄운 뒤 `TEST_BASE_URL` 지정, 기본 `http://127.0.0.1:3099`)와 `test-postgres-advanced.mjs`도 실행합니다.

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

- `agent.py`의 `record_child_gift_wish`, `trigger_santa_magic`에는 `@function_tool`이 없어 LLM이 호출할 수 없습니다 (도구 호출 금지 규칙과 일치하지만 사실상 쓰이지 않는 코드).
- 웹 결제(`pgProvider`)는 토스페이먼츠 결제창형으로 구현돼 있고 키를 넣으면 동작합니다 (단건 상품만, 정기 구독은 자동결제 계약 필요). `appleIapProvider`, `googlePlayProvider`는 스텁이라 호출하면 에러를 던집니다.
- 서버의 남은 출시 작업(Vercel 환경변수, PG 계약, 에이전트 배포 등)은 [PRODUCTION_READINESS.md](./PRODUCTION_READINESS.md)에서 관리합니다.
