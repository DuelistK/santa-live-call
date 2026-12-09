"use client";
// 이용약관 · 개인정보처리방침 · 환불 및 구독 해지 정책 안내 화면

import React, { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { NorthPoleBackdrop } from "@/components/NorthPoleBackdrop";
import { BusinessFooter } from "@/components/BusinessFooter";
import { useBusinessInfo } from "@/context/BusinessInfoContext";
import { SHOW_SUBSCRIPTIONS } from "@/lib/features";

type LegalTab = "terms" | "privacy" | "refund";

/** 정책 시행일. 문구를 바꾸면 함께 고친다 */
const POLICY_EFFECTIVE_DATE = "2026년 12월 8일";

/**
 * 개인정보 처리위탁 및 국외 이전 업체 목록.
 * 업체·국가·보관 기준은 각 업체 공개 문서로 확인한 것만 적는다.
 * "확정 후 기재"인 항목은 운영 설정이 정해지면 반드시 채운다.
 */
const PROCESSORS: {
  name: string;
  country: string;
  task: string;
  items: string;
  retention: string;
}[] = [
  {
    name: "LiveKit, Inc.",
    country: "미국 (통화 중 가장 가까운 서버 경유)",
    task: "실시간 음성·영상 통화 중계",
    items: "아이 음성, 카메라 영상, 산타 수첩 내용(이름·나이·칭찬·약속·선물 힌트)",
    retention: "통화 중 전달만 하며 녹화하지 않음",
  },
  {
    name: "Deepgram, Inc.",
    country: "미국",
    task: "아이 음성을 글자로 변환",
    items: "통화 중 아이 음성",
    retention: "업체 보관 정책에 따름",
  },
  {
    name: "AI 언어 모델 제공사 (확정 후 기재)",
    country: "확정 후 기재",
    task: "산타 대사 생성",
    items: "산타 수첩 내용, 대화 글자 기록",
    retention: "확정 후 기재",
  },
  {
    name: "Google LLC (Gemini API)",
    country: "미국",
    task: "산타 편지 답장 작성",
    items: "편지 내용, 아이 이름·나이",
    retention: "업체 보관 정책에 따름",
  },
  {
    name: "Eleven Labs, Inc.",
    country: "미국",
    task: "산타 대사를 음성으로 합성",
    items: "산타 대사 글자 (아이 이름이 포함될 수 있음)",
    retention: "업체 보관 정책에 따름",
  },
  {
    name: "Anam.AI Ltd",
    country: "영국 (처리 서버: 유럽·미국)",
    task: "산타 얼굴 영상 생성",
    items: "산타 음성",
    retention: "최대 30일 후 삭제 (업체 정책)",
  },
  {
    name: "Vercel, Inc.",
    country: "미국",
    task: "웹 서비스 호스팅·서버 실행",
    items: "서비스 이용 중 주고받는 모든 정보",
    retention: "위탁 계약 종료 시까지",
  },
  {
    name: "Supabase",
    country: "대한민국 (서울 리전 ap-northeast-2에 저장)",
    task: "회원·주문·통화 기록 저장, 로그인 처리",
    items: "아래 '서버에 저장하는 정보' 전체",
    retention: "회원 탈퇴 또는 보관 기간 종료 시까지",
  },
  {
    name: "(주)토스페이먼츠",
    country: "대한민국",
    task: "카드 결제·취소 처리",
    items: "주문번호, 결제 금액, 결제수단 정보",
    retention: "관련 법령에서 정한 기간",
  },
];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-1.5">
      <h2 className="text-[13px] font-bold text-[#F7F2E7]">{title}</h2>
      {children}
    </section>
  );
}

function Bullets({ items }: { items: React.ReactNode[] }) {
  return (
    <ul className="list-disc pl-4 space-y-1">
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ul>
  );
}

function LegalContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const info = useBusinessInfo();
  const company = info?.name || "회사";
  const contact = [info?.phone && `전화 ${info.phone}`, info?.email && `이메일 ${info.email}`]
    .filter(Boolean)
    .join(" · ");
  const initial = (searchParams.get("tab") as LegalTab) || "terms";
  const [tab, setTab] = useState<LegalTab>(
    ["terms", "privacy", "refund"].includes(initial) ? initial : "terms"
  );

  return (
    <div className="relative flex-1 flex flex-col bg-[#0A1120] text-[#F7F2E7] overflow-hidden select-none">
      <NorthPoleBackdrop intensity="normal" />

      <div className="relative z-10 flex-1 overflow-y-auto px-5 pt-6 pb-8 space-y-5">
        <header className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => router.back()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full glass-pill text-xs font-medium text-[#F7F2E7]/90 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#DFBC68]" />
            <span>뒤로</span>
          </button>
          <span className="inline-flex items-center gap-1 text-[11px] text-[#DFBC68] font-semibold">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>약관 및 정책</span>
          </span>
        </header>

        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-[#121C30]/90 border border-[#F6E8C6]/10">
          {(
            [
              { id: "terms", label: "이용약관" },
              { id: "privacy", label: "개인정보" },
              { id: "refund", label: SHOW_SUBSCRIPTIONS ? "환불·해지" : "환불" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`h-9 rounded-xl text-xs font-semibold transition cursor-pointer ${
                tab === item.id
                  ? "bg-[#DFBC68] text-[#0E1628]"
                  : "text-[#C9C1B0] hover:text-[#F7F2E7]"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <article className="rounded-[22px] bg-[#121C30]/95 border border-[#F6E8C6]/10 p-5 space-y-4 text-xs text-[#C9C1B0] leading-relaxed select-text">
          {tab === "terms" && (
            <>
              <h1 className="font-story text-lg font-bold text-[#F7F2E7]">서비스 이용약관</h1>
              <p className="text-[11px] text-[#9B9384]">시행일 {POLICY_EFFECTIVE_DATE}</p>

              <Section title="제1조 (목적)">
                <p>
                  이 약관은 {company}(이하 &lsquo;회사&rsquo;)가 제공하는 산타 영상통화 서비스(이하 &lsquo;서비스&rsquo;)의 이용 조건과 절차, 회사와 이용자의 권리·의무를 정합니다.
                </p>
              </Section>

              <Section title="제2조 (서비스 내용)">
                <p>
                  본 서비스 산타링(SantaRing)은 보호자의 동의 및 감독하에 아동이 AI 산타 캐릭터와 실시간 음성·영상 통화, 편지, 산타 추적, 추억 기록 기능을 체험할 수 있도록 제공합니다.
                </p>
                <p>
                  <strong className="text-[#EDD18B]">산타는 AI 기술로 만든 가상 캐릭터입니다.</strong>{" "}
                  실제 사람이 통화하지 않으며, 산타의 대답은 AI가 자동으로 만들기 때문에 사실과 다르거나 어색한 내용이 나올 수 있습니다. 보호자는 아이가 통화하는 동안 곁에서 함께해 주세요.
                </p>
              </Section>

              <Section title="제3조 (회원과 보호자)">
                <Bullets
                  items={[
                    "유료 상품은 로그인한 보호자 회원만 구매할 수 있습니다. 구매한 이용 시간은 기기가 아니라 회원 계정에 보관되므로 다른 기기에서 같은 계정으로 로그인해도 쓸 수 있습니다.",
                    "아이의 이름·나이 등 정보 입력과 통화 시작은 보호자가 직접 해야 합니다.",
                  ]}
                />
              </Section>

              <Section title="제4조 (유료 상품의 구매와 지급)">
                <Bullets
                  items={[
                    SHOW_SUBSCRIPTIONS
                      ? "모든 유료 이용권(일회성 이용권, 정기 구독) 구매 및 구독 관리는 보호자 확인 절차를 거쳐야 하며, 상품 가격 및 제공 시간은 서버에 게시된 최신 정책을 따릅니다."
                      : "모든 유료 이용권 구매는 보호자 확인 절차를 거쳐야 하며, 상품 가격 및 제공 시간은 서버에 게시된 최신 정책을 따릅니다.",
                    "상품의 가격, 제공 시간, 이용 기간은 스토어와 결제 화면에 표시합니다.",
                    "이용 시간은 결제가 승인되는 즉시 회원 계정에 지급됩니다.",
                    "이용 기간이 지난 이용 시간은 소멸합니다.",
                    "하루 결제 금액은 5만원 미만으로 제한합니다.",
                  ]}
                />
              </Section>

              <Section title="제5조 (이용 시간의 측정)">
                <p>
                  영상통화 이용 시간은 실제 산타와 대화가 시작된 시점부터 서버 기준으로 측정되며, 네트워크 장애나 연결 실패로 대화가 시작되지 않은 경우에는 차감되지 않습니다.
                </p>
              </Section>

              <Section title="제6조 (청약철회와 환불)">
                <p>
                  청약철회와 환불은 &lsquo;환불&rsquo; 탭의 환불정책을 따릅니다. 이용 시간은 나누어 쓸 수 있는 디지털 콘텐츠이므로, 일부를 사용한 뒤에도 남은 이용분에 대해서는 환불을 신청할 수 있습니다.
                </p>
              </Section>

              <Section title="제7조 (서비스 장애와 보상)">
                <p>
                  회사의 시스템 장애로 서비스를 정상적으로 이용하지 못한 경우, 고객센터로 알려 주시면 확인 후 이용 시간을 다시 지급하거나 해당 결제를 전액 환불합니다.
                </p>
              </Section>

              <Section title="제8조 (이용 제한)">
                <p>
                  타인의 계정이나 결제수단을 도용하거나, 서비스를 비정상적인 방법으로 이용하거나, 다른 이용자에게 피해를 주는 경우 회사는 이용을 제한할 수 있습니다.
                </p>
              </Section>

              <Section title="제9조 (분쟁 해결)">
                <p>
                  서비스 이용과 관련한 문의나 불만은 고객센터{contact ? `(${contact})` : ""}로 접수해 주세요. 합의가 되지 않으면 한국소비자원 또는 콘텐츠분쟁조정위원회에 조정을 신청할 수 있으며, 소송은 민사소송법에 따른 관할 법원에서 진행합니다.
                </p>
              </Section>

              <Section title="제10조 (약관의 변경)">
                <p>
                  회사는 관련 법령을 위반하지 않는 범위에서 약관을 바꿀 수 있습니다. 바꿀 때는 시행일 7일 전(이용자에게 불리한 변경은 30일 전)부터 서비스 화면에 알립니다.
                </p>
              </Section>
            </>
          )}

          {tab === "privacy" && (
            <>
              <h1 className="font-story text-lg font-bold text-[#F7F2E7]">개인정보처리방침</h1>
              <p className="text-[11px] text-[#9B9384]">시행일 {POLICY_EFFECTIVE_DATE}</p>
              <p>
                회사는 아동의 개인정보를 보호하기 위해 최소한의 정보(아이 닉네임/이름, 연령대, 보호자가 입력한 칭찬·약속 메모)만 처리합니다.
              </p>

              <Section title="1. 기기(브라우저)에만 저장하는 정보">
                <p>아래 정보는 이용자의 기기 브라우저에만 저장되며 회사 서버에는 보관하지 않습니다.</p>
                <Bullets
                  items={[
                    "산타 수첩: 아이 이름, 나이, 칭찬할 일, 약속할 습관, 선물 힌트",
                    "칭찬 도장, 통화 리포트(대화 글자 기록, 희망 선물)",
                    "통화 하이라이트 영상 (기기 안에서 만들어지며 서버로 올리지 않음)",
                  ]}
                />
                <p>브라우저의 사이트 데이터를 지우면 함께 삭제됩니다.</p>
              </Section>

              <Section title="2. 서버에 저장하는 정보">
                <Bullets
                  items={[
                    "회원 정보: 이메일, 로그인 방식(이메일·카카오·구글), 회원 식별번호",
                    "결제 정보: 주문번호, 상품, 결제 금액, 결제 상태, 결제사 거래번호, 환불 기록",
                    "통화 기록: 통화 시작·종료 시각, 이용 시간, 아이 프로필 식별번호",
                    "산타 편지: 아이 이름, 나이, 편지 내용, 산타 답장",
                    "어드벤트 캘린더 수령 기록, 서비스 이용을 위한 세션 쿠키",
                  ]}
                />
                <p>
                  <strong className="text-[#EDD18B]">결제 정보 비저장 원칙:</strong>{" "}
                  회사는 신용카드 번호, 유효기간, CVC 등 민감한 결제 수단 정보를 서비스 서버나 로그에 직접 저장하지 않으며, 인증된 PG사 및 앱스토어 결제 토큰/거래 식별자만 안전하게 보관합니다.
                </p>
              </Section>

              <Section title="3. 카메라와 마이크">
                <Bullets
                  items={[
                    "마이크: 아이가 산타와 대화하기 위해 사용합니다. 음성은 통화 중 글자로 바뀌어 산타의 대답을 만드는 데 쓰이며, 회사 서버에 녹음 파일로 저장하지 않습니다.",
                    "카메라: 영상통화 화면을 위해 사용하며, 통화 화면에서 끌 수 있습니다. 회사는 카메라 영상을 녹화하거나 저장하지 않습니다.",
                    "통화 하이라이트 영상은 사용자의 기기 브라우저 내에서 생성되며, 보호자가 원할 때 직접 저장하거나 삭제할 수 있습니다.",
                  ]}
                />
              </Section>

              <Section title="4. 이용 목적">
                <Bullets
                  items={[
                    "아이 이름에 맞춘 산타 통화와 편지 제공",
                    "회원 확인, 이용 시간 지급·차감, 결제·환불 처리",
                    "고객 문의 응대, 부정 이용 방지, 분쟁 처리",
                  ]}
                />
              </Section>

              <Section title="5. 만 14세 미만 아동의 개인정보">
                <p>
                  회사는 만 14세 미만 아동의 개인정보를 처리할 때 법정대리인(보호자)의 동의를 받습니다. 아동 정보는 보호자가 직접 입력하며, 보호자는 언제든 아동 정보의 열람·정정·삭제와 처리 정지를 요청할 수 있습니다.
                </p>
              </Section>

              <Section title="6. 처리위탁과 국외 이전">
                <p>
                  서비스 제공을 위해 아래 업체에 개인정보 처리를 맡기며, 해외 업체에는 통화 또는 서비스 이용 시점에 네트워크로 전송합니다. 국외 이전을 원하지 않으면 통화 기능을 이용하지 않거나 회원 탈퇴를 요청할 수 있으며, 이 경우 통화 서비스를 이용할 수 없습니다.
                </p>
                <div className="space-y-2">
                  {PROCESSORS.map((p) => (
                    <div
                      key={p.name}
                      className="rounded-xl bg-[#0E1628]/70 border border-[#F6E8C6]/10 p-3 space-y-0.5"
                    >
                      <p className="font-semibold text-[#F7F2E7]">{p.name}</p>
                      <p>국가: {p.country}</p>
                      <p>업무: {p.task}</p>
                      <p>항목: {p.items}</p>
                      <p>보관: {p.retention}</p>
                    </div>
                  ))}
                </div>
              </Section>

              <Section title="7. 보유 기간과 파기">
                <p>회원 탈퇴를 요청하면 지체 없이 파기합니다. 다만 관련 법령에 따라 아래 기록은 정해진 기간 동안 보관합니다.</p>
                <Bullets
                  items={[
                    "계약 또는 청약철회, 대금 결제와 재화 공급에 관한 기록: 5년 (전자상거래법)",
                    "소비자 불만 또는 분쟁 처리에 관한 기록: 3년 (전자상거래법)",
                    "서비스 접속 기록: 3개월 (통신비밀보호법)",
                  ]}
                />
              </Section>

              <Section title="8. 이용자와 보호자의 권리">
                <p>
                  개인정보 열람·정정·삭제·처리 정지와 회원 탈퇴는 고객센터{contact ? `(${contact})` : ""}로 요청할 수 있으며, 본인 또는 법정대리인임을 확인한 뒤 지체 없이 처리합니다.
                </p>
              </Section>

              <Section title="9. 쿠키">
                <p>
                  로그인 상태와 이용 시간을 확인하기 위한 필수 세션 쿠키만 사용하며, 광고·분석용 쿠키는 사용하지 않습니다.
                </p>
              </Section>

              <Section title="10. 안전성 확보 조치">
                <p>
                  모든 통신은 암호화(HTTPS)해 전송하고, 데이터베이스는 회사 서버를 통해서만 접근하도록 막아 두며, 관리자 기능은 별도 인증을 거쳐야 쓸 수 있습니다.
                </p>
              </Section>

              <Section title="11. 개인정보 보호책임자">
                <Bullets
                  items={[
                    `성명: ${info?.privacyOfficer || "고객센터로 문의"}`,
                    `연락처: ${info?.privacyOfficerEmail || contact || "고객센터로 문의"}`,
                  ]}
                />
                <p>
                  개인정보 침해에 대한 신고나 상담은 개인정보침해신고센터(국번 없이 118), 개인정보분쟁조정위원회(1833-6972)에도 할 수 있습니다.
                </p>
              </Section>
            </>
          )}

          {tab === "refund" && (
            <>
              <h1 className="font-story text-lg font-bold text-[#F7F2E7]">
                {SHOW_SUBSCRIPTIONS ? "환불 및 구독 해지 정책" : "환불 정책"}
              </h1>
              <p className="text-[11px] text-[#9B9384]">시행일 {POLICY_EFFECTIVE_DATE}</p>

              <Section title="1. 사용하지 않은 이용권">
                <p>
                  결제일로부터 7일 이내 미사용 상태인 경우 전액 환불이 가능하며, 환불 승인 시 지급된 미사용 통화 시간 및 횟수는 즉시 회수됩니다.
                </p>
              </Section>

              <Section title="2. 일부 사용한 이용권">
                <p>
                  일부를 사용했거나 결제 후 7일이 지났더라도, 이용 기간 안에 남은 이용분이 있으면 남은 비율만큼 환불합니다.
                </p>
                <Bullets
                  items={[
                    "환불 금액 = 결제 금액 × (남은 이용 시간 ÷ 지급한 이용 시간), 1원 미만은 버립니다.",
                    "예: 9,900원에 10분을 사서 6분을 썼다면 9,900원 × 4/10 = 3,960원을 환불합니다.",
                    "이용 기간이 지나 소멸한 이용분, 무료 체험 시간, 이벤트로 받은 시간은 환불 대상이 아닙니다.",
                    "이용권에 함께 드리는 산타 편지는 환불 금액 계산에 넣지 않으며, 환불하면 남은 편지도 함께 사라집니다.",
                    "통화 중에는 환불을 신청할 수 없습니다. 통화를 마친 뒤 신청해 주세요.",
                  ]}
                />
              </Section>

              {SHOW_SUBSCRIPTIONS && (
                <Section title="정기 구독 해지">
                  <p>
                    보호자는 다음 결제 예정일 이전 언제든지 구독 관리 화면(또는 iOS/Android 스토어 구독 관리)에서 자동 갱신을 해지할 수 있으며, 해지 후에도 현재 결제 기간 만료일까지 남은 혜택을 이용할 수 있습니다.
                  </p>
                </Section>
              )}

              <Section title="3. 연결 오류와 서비스 장애">
                <p>
                  서버 또는 통신 오류로 산타와 실제 대화가 시작되지 않은 통화 세션은 자동으로 0초 정산되어 잔여 시간이 차감되지 않습니다.
                </p>
                <p>
                  통화 중 회사의 장애로 끊겼다면 고객센터로 알려 주세요. 확인 후 이용 시간을 다시 지급하거나, 사용 여부와 관계없이 해당 결제를 전액 환불합니다.
                </p>
              </Section>

              <Section title="4. 중복 결제와 미지급">
                <p>
                  같은 상품이 두 번 결제되었거나 결제 후 이용 시간이 지급되지 않았다면, 구매 내역 화면의 &lsquo;구매 내역 다시 불러오기&rsquo;를 눌러 주세요. 해결되지 않으면 고객센터로 알려 주시면 확인 후 지급하거나 전액 환불합니다.
                </p>
              </Section>

              <Section title="5. 신청 방법과 처리 기간">
                <Bullets
                  items={[
                    "스토어 > 구매 내역에서 해당 주문의 '환불 신청'을 누르면 예상 환불 금액을 확인한 뒤 바로 신청할 수 있습니다.",
                    `화면에서 신청하기 어렵다면 고객센터${contact ? `(${contact})` : ""}로 요청해 주세요.`,
                    "환불은 신청일로부터 3영업일 이내에 결제 취소로 처리합니다. 카드사 사정에 따라 카드 대금에 반영되기까지 며칠 더 걸릴 수 있습니다.",
                  ]}
                />
              </Section>
            </>
          )}
        </article>
        <BusinessFooter />
      </div>
    </div>
  );
}

export default function LegalPage() {
  return (
    <Suspense
      fallback={
        <div className="flex-1 flex items-center justify-center bg-[#0A1120] text-[#C9C1B0] text-xs">
          정책을 불러오는 중...
        </div>
      }
    >
      <LegalContent />
    </Suspense>
  );
}
