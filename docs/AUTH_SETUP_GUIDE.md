# AUTH_SETUP_GUIDE.md — 보호자 로그인(이메일·구글·카카오) 설정 가이드

결제는 로그인한 보호자 회원만 할 수 있습니다. 구매한 통화 시간을 기기가 아니라 계정에 보관하기 위해서입니다.
로그인은 Supabase Auth를 **서버에서만** 호출하고, 확인된 계정을 앱의 `users` 행과 연결합니다 (설계 이유는 루트 `context-notes.md` 참고).

> 각 콘솔의 메뉴 이름은 바뀔 수 있습니다. 화면이 다르면 같은 의미의 메뉴를 찾아 주세요.

---

## 1. 환경변수 (`frontend/.env.local`, Vercel 환경변수)

| 변수 | 값 | 위치 |
|---|---|---|
| `SUPABASE_URL` | `https://<project-ref>.supabase.co` | Supabase → Project Settings → API |
| `SUPABASE_ANON_KEY` | anon 키 또는 publishable 키 | 같은 화면 (service_role 키는 넣지 마세요) |
| `SUPABASE_SECRET_KEY` | (운영 권장) `sb_secret_`로 시작하는 secret 키 | Project Settings → API Keys. 2번의 6단계 참고 |

- `NEXT_PUBLIC_` 접두사를 붙이지 않습니다. 브라우저에는 키가 전달되지 않습니다.
- `SUPABASE_SECRET_KEY`가 있으면 anon 키 대신 이 키를 쓰고, 요청마다 사용자 IP를 Supabase에 전달합니다. 없으면 anon 키로 동작합니다. 예전 형식의 `service_role` 키(JWT)는 넣어도 무시합니다.
- 두 값이 없으면 `/login` 화면에 "로그인 기능이 아직 설정되지 않았어요" 안내가 뜨고, 로그인 API는 503을 돌려줍니다.

## 2. Supabase Auth 기본 설정

1. **Authentication → URL Configuration**
   - Site URL: 운영 주소 (예: `https://santa.example.com`)
   - Redirect URLs에 추가: `http://localhost:3000/**`, `https://<운영 도메인>/**`, (스테이징이 있으면) 스테이징 주소
2. **Authentication → Sign In / Providers → Email**
   - Email 가입 허용, **Confirm email 켜기**
3. **Authentication → Emails → Templates → Confirm signup**
   - 메일 본문의 링크를 아래로 바꿉니다. 가입한 브라우저와 메일을 여는 브라우저가 달라도 인증되게 하기 위해서입니다.
     ```html
     <a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email&next={{ .RedirectTo }}">가입 완료하기</a>
     ```
4. **운영 전: Authentication → Emails → SMTP Settings**에 발송 서비스(Resend, AWS SES 등)를 연결합니다. Supabase 기본 메일은 시간당 발송량이 매우 적습니다.
5. **운영 전: Authentication → Rate Limits** 값을 확인합니다. 로그인 요청이 모두 우리 서버에서 나가므로, IP 기준 제한에 한꺼번에 걸릴 수 있습니다. 6단계를 하면 제한이 사용자 IP별로 적용됩니다.
6. **운영 전: 사용자 IP 전달 켜기.** 이 순서를 지켜 주세요.
   1. **Project Settings → API Keys**에서 secret 키(`sb_secret_...`)를 만들고 복사합니다. 이 키는 관리자 권한이 있으니 서버 환경변수에만 넣고, 메신저·문서에 붙이지 마세요.
   2. Vercel(운영) 환경변수에 `SUPABASE_SECRET_KEY`로 넣고 다시 배포합니다.
   3. 배포 후 **Authentication → Rate Limits → IP Address Forwarding**에서 **Enable IP address forwarding**을 켜고 저장합니다.
   - 사용자 IP는 Vercel이 붙여 주는 `x-forwarded-for` 헤더의 첫 값을 씁니다. Vercel처럼 이 헤더를 직접 덮어쓰는 프록시 뒤에서만 믿을 수 있으니, 다른 곳에 배포하면 이 부분을 다시 확인하세요.

## 3. 구글 로그인

1. Google Cloud Console에서 프로젝트를 만들고 **OAuth 동의 화면**을 설정합니다.
   - 사용자 유형: 외부, 앱 이름·지원 이메일 입력
   - 범위: `openid`, `email`, `profile`만 사용 (민감 범위가 아니라 별도 앱 심사가 보통 필요 없습니다)
   - 개발 중에는 "테스트" 상태라 등록한 테스트 사용자만 로그인됩니다. 출시 전에 "프로덕션"으로 게시하세요.
2. **사용자 인증 정보 → OAuth 클라이언트 ID 만들기** (유형: 웹 애플리케이션)
   - 승인된 리디렉션 URI: `https://<project-ref>.supabase.co/auth/v1/callback`
3. 발급된 클라이언트 ID·보안 비밀을 **Supabase → Authentication → Sign In / Providers → Google**에 넣고 켭니다.

### 3-1. 브랜드 인증 (구글 로그인 화면에 앱 이름·로고 표시)

브랜드 인증 전에는 구글 계정 선택 화면에 앱 이름 대신 `<project-ref>.supabase.co`가 보입니다. 구글은 외부 사용자용으로 게시된 앱의 이름·로고를 브랜드 인증을 마친 뒤에만 보여 줍니다. 기본 범위(`openid`, `email`, `profile`)만 쓰므로 무거운 앱 심사는 필요 없고, 가벼운 브랜드 인증만 받으면 됩니다.

준비물 (사이트 쪽은 반영 완료)
- 홈페이지 `https://santaring.app/`: 로그인 없이 열리고, 하단에 앱 이름 "산타링(SantaRing)"과 서비스 소개, 개인정보처리방침 링크가 있습니다.
- 개인정보처리방침 `https://santaring.app/legal?tab=privacy`: 홈페이지와 같은 도메인이고, 구글·카카오 로그인으로 받는 정보의 사용 범위를 적어 두었습니다.
- 서비스 약관 `https://santaring.app/legal?tab=terms`
- 로고 `frontend/public/images/santaring-logo-120.png` (120×120 PNG, 1MB 이하, 정사각형)

순서
1. **Google Search Console**에서 `santaring.app` 도메인 소유를 확인합니다 (DNS TXT 레코드). Google Cloud 프로젝트의 소유자·편집자 계정으로 확인해야 합니다. 확인한 김에 **Sitemaps** 메뉴에 `https://santaring.app/sitemap.xml`을 제출하고, **URL 검사**에서 홈 주소의 색인 생성을 요청하면 구글 검색 노출도 빨라집니다.
2. Google Cloud Console → **Google 인증 플랫폼 → 브랜딩**에 입력합니다.
   - 앱 이름: `산타링(SantaRing)` (홈페이지에 보이는 이름과 같게. "Google"이 들어간 이름은 안 됩니다)
   - 사용자 지원 이메일, 개발자 연락처 이메일
   - 앱 로고: 위 PNG
   - 앱 홈페이지·개인정보처리방침·서비스 약관: 위 주소 그대로 (홈페이지의 개인정보처리방침 링크와 같은 주소여야 합니다)
   - 승인된 도메인: `santaring.app` (먼저 추가한 뒤 주소들을 넣습니다. `supabase.co`는 우리가 소유 확인을 할 수 없으니 넣지 않습니다)
3. **대상(Audience)**에서 게시 상태를 **프로덕션(In production)**으로 바꿉니다. 테스트 상태에서는 등록한 테스트 사용자만 로그인됩니다.
4. 브랜딩 화면에서 인증을 신청합니다. 자동 검사는 보통 몇 분, 수동 검토로 넘어가면 영업일 2~3일 걸립니다. 검사 중에는 브랜딩을 고칠 수 없습니다.
5. 통과하면 **7일 안에 "브랜딩 게시(Publish branding)"**를 눌러야 실제 로그인 화면에 반영됩니다.
6. 실제 로그인 화면을 다시 확인합니다. 브랜드 인증 뒤에도 `supabase.co` 주소가 남으면 Supabase 커스텀 도메인(유료, Pro 플랜 + 월 $10)이나 구글 로그인 버튼 직접 연동(`signInWithIdToken`)을 검토합니다.

로고를 바꾸면 인증을 다시 받아야 합니다.

## 4. 카카오 로그인

1. Kakao Developers에서 애플리케이션을 추가합니다.
2. **앱 → 플랫폼 키 → REST API 키**를 확인합니다. Supabase의 Client ID 자리에 이 값을 씁니다.
3. **카카오 로그인 → 사용 설정 → 상태 ON**. Redirect URI는 **앱 → 플랫폼 키 → REST API 키** 상세의 **리다이렉트 URI**에 `https://<project-ref>.supabase.co/auth/v1/callback`을 등록합니다.
4. **앱 → 플랫폼 키 → REST API 키 → 클라이언트 시크릿**에서 **코드 생성**을 누르고, **활성화 ON** 상태로 **저장**합니다. (예전 콘솔의 "보안 → Client Secret" 메뉴는 없어졌습니다.)
5. **카카오 로그인 → 동의항목**: 닉네임, 프로필 사진, **카카오계정(이메일)**
   - 이메일 동의항목은 **비즈 앱**이어야 설정할 수 있습니다. 사업자 등록 전이면 **앱 → 일반 → 비즈니스 정보 → 개인 개발자 비즈 앱**으로 전환합니다 (카카오디벨로퍼스 계정 본인인증 필요). Supabase 카카오 연동은 이메일을 요청하므로, 비즈 앱 전환 전에는 카카오 로그인이 실패할 수 있습니다.
6. **Supabase → Authentication → Sign In / Providers → Kakao**에 REST API 키와 Client Secret을 넣고 켭니다.

## 5. 동작 확인 순서

1. `frontend/.env.local`에 1번 환경변수를 넣고 `npm run dev`
2. `/login`에서 이메일 회원가입 → 받은 메일의 링크 클릭 → `/store/account`에 로그인 계정이 표시되는지 확인
3. 로그아웃 후 이메일 로그인, 구글, 카카오 순서로 확인
4. 다른 브라우저(또는 시크릿 창)에서 같은 계정으로 로그인했을 때 같은 잔여 시간이 보이는지 확인
5. 로그인하지 않은 상태로 `/store/checkout`에 들어가면 "로그인하고 결제하기" 안내가 나오는지 확인

## 6. PG 심사용 테스트 계정

- 배포한 사이트의 `/login`에서 **심사 전용 이메일 계정**을 새로 만들고, 그 이메일·비밀번호를 PG 신청서의 테스트 계정 칸에 적습니다.
- 실제로 쓰는 개인 계정이나 운영자 계정은 넣지 않습니다.

### 예외 로그인 계정 (메일을 받을 수 없는 심사용 주소)

메일 인증 없이 바로 쓰는 심사용 계정이 필요하면 서버 환경변수로 켭니다. Supabase Auth를 거치지 않고 서버가 직접 확인합니다.

| 변수 | 예 |
|---|---|
| `REVIEW_LOGIN_EMAIL` | `test@example.com` |
| `REVIEW_LOGIN_PASSWORD` | 심사용 비밀번호 |

- 두 값이 **모두 있을 때만** 켜집니다. 운영(Vercel)에서도 동작하므로, 심사 기간에만 넣고 **끝나면 두 변수를 지우고 재배포**하세요.
- 이 계정은 `/login`의 **로그인** 탭으로 들어갑니다. 같은 이메일로 회원가입하거나 틀린 비밀번호를 넣으면 막고, Supabase로는 보내지 않습니다.
- 처음 로그인하면 회원(`users.auth_provider = 'review'`)이 만들어지고, 이후 어느 기기에서 로그인해도 같은 회원으로 전환됩니다.
- 누구나 이 이메일·비밀번호로 들어올 수 있는 공유 계정입니다. 추측하기 쉬운 비밀번호(예: `test1234`)는 심사 기간이 길어질수록 위험하니, 가능하면 긴 비밀번호를 쓰세요.

## 7. 계정 연결 규칙 (요약)

- 처음 로그인하면, 지금 기기의 비로그인 사용자를 그대로 회원으로 바꿉니다. 무료 체험은 기본으로 없고, `WELCOME_TRIAL_SECONDS`를 넣으면 첫 로그인 때 계정당 한 번만 줍니다.
- 이미 가입한 계정으로 다른 기기에서 로그인하면, 그 계정으로 전환합니다. 그 기기의 비로그인 사용 기록은 버립니다. 체험 시간은 다시 주지 않습니다.
- 같은 이메일의 구글·카카오·이메일 로그인은 Supabase가 같은 계정으로 묶습니다 (이메일이 인증된 경우).
