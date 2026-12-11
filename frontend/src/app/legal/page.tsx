"use client";
// 이용약관 · 개인정보처리방침 · 환불 및 구독 해지 정책 안내 화면

import React, { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { NorthPoleBackdrop } from "@/components/NorthPoleBackdrop";
import { BusinessFooter } from "@/components/BusinessFooter";
import { useBusinessInfo } from "@/context/BusinessInfoContext";
import { SHOW_SUBSCRIPTIONS } from "@/lib/features";

type LegalTab = "terms" | "privacy" | "refund";

/** 정책 시행일. 문구를 바꾸면 함께 고친다 */
const POLICY_EFFECTIVE_DATE = "2026년 12월 11일";

/**
 * 법정 공개 대상 업체 (개인정보보호법 제26조 처리위탁, 제28조의8 국외 이전).
 * 아이·보호자 정보를 실제로 받는 업체만 적는다. 산타 대사·음성에도 아이 이름과 보호자·아이가 말한 내용이
 * 들어가므로 산타 목소리·영상 업체도 포함한다. 로그인 수단 제공자(카카오·구글)는 위탁이 아니라 적지 않는다.
 * 본문에는 업체명·기술명을 쓰지 않고, 이 목록은 '상세보기'에만 보여 준다. 업체를 바꾸면 함께 고친다.
 */
const DOMESTIC_PROCESSORS: { name: string; task: string }[] = [
  { name: "Supabase, Inc.", task: "회원·결제·편지 정보 보관, 로그인" },
  { name: "(주)토스페이먼츠", task: "결제 및 결제 취소" },
];

const OVERSEAS_TRANSFERS: {
  name: string;
  contact: string;
  country: string;
  items: string;
  purpose: string;
  when: string;
  retention: string;
}[] = [
  {
    name: "Vercel, Inc.",
    contact: "privacy@vercel.com",
    country: "미국",
    items: "서비스 이용 중 주고받는 정보",
    purpose: "서비스 운영",
    when: "서비스 이용 시 네트워크로 전송",
    retention: "위탁 계약 종료 시까지",
  },
  {
    name: "LiveKit Incorporated",
    contact: "privacy@livekit.io",
    country: "미국",
    items: "아이 음성·영상, 산타 수첩 내용",
    purpose: "영상통화 연결",
    when: "통화 중 네트워크로 전송",
    retention: "통화 종료 시까지",
  },
  {
    name: "Deepgram, Inc.",
    contact: "security@deepgram.com",
    country: "미국",
    items: "아이 음성",
    purpose: "음성 인식",
    when: "통화 중 네트워크로 전송",
    retention: "업체 정책에 따름",
  },
  {
    name: "OpenAI OpCo, LLC",
    contact: "privacy@openai.com",
    country: "미국",
    items: "아이 이름·나이, 산타 수첩 내용, 대화 내용, 편지 내용",
    purpose: "산타 대화와 편지 답장 작성",
    when: "통화 중 또는 편지를 보낼 때 네트워크로 전송",
    retention: "최대 30일 (부정 이용 감시 기록, 학습에 쓰지 않음)",
  },
  {
    name: "Eleven Labs Inc.",
    contact: "dpo@elevenlabs.io",
    country: "미국",
    items: "산타 대사 (아이 이름과 대화 내용이 포함될 수 있음)",
    purpose: "산타 목소리 생성",
    when: "통화 중 또는 편지 답장을 들을 때 네트워크로 전송",
    retention: "업체 정책에 따름",
  },
  {
    name: "Anam AI Ltd",
    contact: "support@anam.ai",
    country: "영국 (처리 서버: 유럽·미국)",
    items: "산타 음성 (아이 이름과 대화 내용이 포함될 수 있음)",
    purpose: "산타 영상 생성",
    when: "통화 중 네트워크로 전송",
    retention: "업체 정책에 따름",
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
  // 개인정보 요청·분쟁·환불 접수는 기록이 남는 이메일로만 받는다 (전화번호는 법정 사업자 정보로 하단에만 표시)
  const emailContact = info?.email ? `이메일 ${info.email}` : "";
  const queryTab = searchParams.get("tab") as LegalTab | null;
  const resolvedTab: LegalTab =
    queryTab && ["terms", "privacy", "refund"].includes(queryTab) ? queryTab : "terms";
  const [tab, setTab] = useState<LegalTab>(resolvedTab);

  // 하단 푸터 링크 등으로 /legal?tab=...가 바뀔 때도 탭 상태를 동기화
  useEffect(() => {
    setTab(resolvedTab);
  }, [resolvedTab]);

  const handleGoBack = () => {
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
    } else {
      router.push("/");
    }
  };

  return (
    <div className="relative flex-1 flex flex-col bg-[#0A1120] text-[#F7F2E7] overflow-hidden select-none">
      <NorthPoleBackdrop intensity="normal" />

      <div className="relative z-10 flex-1 overflow-y-auto px-5 pt-6 pb-8 space-y-5">
        <header className="flex items-center justify-between">
          <button
            type="button"
            onClick={handleGoBack}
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
                  이 약관은 {company}(이하 &lsquo;회사&rsquo;)가 제공하는 산타링(SantaRing) 서비스(이하 &lsquo;서비스&rsquo;)의 이용 조건과 회사와 이용자의 권리·의무를 정합니다.
                </p>
              </Section>

              <Section title="제2조 (서비스와 AI 캐릭터)">
                <Bullets
                  items={[
                    "서비스는 아이가 보호자의 감독 아래 AI 산타 캐릭터와 영상통화·편지 등을 즐기는 오락 서비스입니다.",
                    <>
                      <strong className="text-[#EDD18B]">산타는 AI가 만든 가상 캐릭터입니다.</strong>{" "}
                      대답은 자동으로 만들어져 사실과 다르거나 어색할 수 있으며, 회사는 그 정확성이나 특정 교육 효과를 보증하지 않습니다.
                    </>,
                    "보호자는 아이가 서비스를 이용하는 동안 곁에서 지켜봐야 합니다.",
                  ]}
                />
              </Section>

              <Section title="제3조 (회원과 보호자)">
                <Bullets
                  items={[
                    "회원 가입은 만 19세 이상의 보호자만 할 수 있으며, 아이는 회원이 아닙니다.",
                    "유료 상품은 로그인한 보호자 회원만 구매할 수 있으며, 구매한 이용권은 회원 계정에 보관됩니다.",
                    "아이 정보 입력, 결제, 통화 시작은 보호자가 직접 해야 하며, 보호자는 자기 계정과 결제수단을 관리할 책임이 있습니다.",
                  ]}
                />
              </Section>

              <Section title="제4조 (유료 이용권)">
                <Bullets
                  items={[
                    "상품별 가격, 통화 시간, 편지 수, 특전, 이용 기간은 스토어와 결제 화면에 표시한 내용을 따릅니다.",
                    "이용권은 결제가 승인되면 바로 지급되며, 이용 기간이 지나면 남은 시간·편지·특전은 소멸합니다.",
                    "하루 결제 금액은 5만원 미만으로 제한합니다.",
                    "무료 또는 이벤트로 지급한 이용분은 회사가 정한 조건에 따라 제공하며, 바꾸거나 거둘 수 있습니다.",
                  ]}
                />
              </Section>

              <Section title="제5조 (이용 시간의 측정)">
                <p>
                  통화 시간은 산타와 대화가 시작된 때부터 회사 서버 기준으로 잽니다. 대화가 시작되기 전에 연결이 끊기면 차감하지 않습니다.
                </p>
              </Section>

              <Section title="제6조 (청약철회와 환불)">
                <p>청약철회와 환불은 &lsquo;환불&rsquo; 탭의 환불정책을 따릅니다.</p>
              </Section>

              <Section title="제7조 (서비스의 변경과 중단)">
                <Bullets
                  items={[
                    "회사는 운영상·기술상 필요에 따라 서비스의 내용(캐릭터, 목소리, 화면, 기능 등)을 바꿀 수 있습니다.",
                    "점검, 설비 장애, 통신 사업자나 외부 업체의 장애 등으로 서비스가 일시 중단될 수 있습니다.",
                    "서비스를 종료할 때는 30일 전에 알리고, 남은 유료 이용분은 환불정책에 따라 돌려드립니다.",
                  ]}
                />
              </Section>

              <Section title="제8조 (회사의 책임 제한)">
                <Bullets
                  items={[
                    "회사는 회사의 고의 또는 과실 없이 생긴 손해에 대해 책임지지 않습니다. 이용자의 기기·네트워크·브라우저 설정 문제, 천재지변, 외부 업체 장애가 이에 해당합니다.",
                    "브라우저에만 저장되는 정보(산타 수첩, 도장, 통화 리포트, 하이라이트 영상)는 브라우저 데이터를 지우거나 기기를 바꾸면 사라지며, 회사는 이를 복구할 수 없습니다.",
                    "회사의 경과실로 손해가 생긴 경우 회사의 배상 책임은 손해가 생긴 유료 상품의 결제 금액을 한도로 합니다.",
                  ]}
                />
              </Section>

              <Section title="제9조 (이용자의 의무와 이용 제한)">
                <p>
                  타인의 계정·결제수단 도용, 부당한 결제 취소 요청, 서비스의 비정상적 이용이나 무단 복제·수집, 다른 이용자나 회사에 피해를 주는 행위를 하면 회사는 사전 통지 없이 이용을 제한하거나 계약을 해지할 수 있습니다.
                </p>
              </Section>

              <Section title="제10조 (권리의 귀속)">
                <p>
                  산타 캐릭터, 목소리, 영상, 화면 등 서비스의 모든 콘텐츠에 대한 권리는 회사에 있습니다. 이용자는 통화 하이라이트 영상과 임명장을 개인적·비영리 목적으로만 쓸 수 있습니다.
                </p>
              </Section>

              <Section title="제11조 (회원 탈퇴)">
                <p>
                  회원은 고객센터로 탈퇴를 요청할 수 있습니다. 탈퇴하면 남은 이용권은 소멸하므로, 환불을 원하면 탈퇴 전에 신청해야 합니다.
                </p>
              </Section>

              <Section title="제12조 (불만·분쟁 처리)">
                <p>
                  서비스 이용 중 불편이나 분쟁은 {emailContact || "고객센터 이메일"}로 접수해 주세요. 회사는 접수 내용을 확인하고 처리 결과를 지체 없이 알려 드립니다.
                </p>
              </Section>

              <Section title="제13조 (약관의 변경)">
                <p>
                  회사는 관련 법령을 위반하지 않는 범위에서 약관을 바꿀 수 있으며, 시행일 7일 전(이용자에게 불리한 변경은 30일 전)부터 서비스 화면에 알립니다. 시행일 이후 서비스를 계속 이용하면 바뀐 약관에 동의한 것으로 봅니다.
                </p>
              </Section>
            </>
          )}

          {tab === "privacy" && (
            <>
              <h1 className="font-story text-lg font-bold text-[#F7F2E7]">개인정보처리방침</h1>
              <p className="text-[11px] text-[#9B9384]">시행일 {POLICY_EFFECTIVE_DATE}</p>
              <p>{company}(이하 &lsquo;회사&rsquo;)는 서비스에 꼭 필요한 개인정보만 처리합니다.</p>

              <Section title="1. 처리 목적과 항목">
                <p>회사는 아래 정보를 별도 동의 없이 처리하며, 항목마다 법적 근거를 함께 적습니다.</p>
                <p className="font-semibold text-[#F7F2E7]">보호자 정보</p>
                <Bullets
                  items={[
                    "회원 관리: 이메일, 로그인 방식, 약관 동의 기록(약관 버전·동의 일시) (보호자와의 이용계약 이행, 개인정보 보호법 제15조 제1항 제4호)",
                    "결제·환불: 주문·결제·환불 기록 (이용계약 이행, 같은 항 제4호 / 보관은 전자상거래법에 따른 의무, 같은 항 제2호). 카드번호 등 결제수단 정보는 결제사가 직접 받으며 회사는 보관하지 않습니다.",
                    "이용권 관리: 통화 시간·편지 지급과 사용 기록, 통화 시각 (이용계약 이행, 같은 항 제4호)",
                    "보안·부정 이용 방지: 로그인 기록(접속 일시, IP 주소), 로그인 유지용 쿠키 (이용계약 이행과 통신비밀보호법에 따른 보관, 같은 항 제4호·제2호)",
                  ]}
                />
                {/* 구글 브랜드 인증 요건: 구글 사용자 데이터의 사용·보관·공유 범위 공개 */}
                <p>
                  구글·카카오 계정으로 로그인하면 그 계정의 이메일과 계정 식별번호를 받아 회원 확인과 이용권 보관에만 쓰고, 회원 탈퇴 시 함께 삭제합니다. 광고에 쓰거나 다른 회사에 판매·제공하지 않습니다.
                </p>
                <p className="font-semibold text-[#F7F2E7]">보호자가 입력하거나 감독하는 통화·편지의 아이 정보 (보호자와의 이용계약 이행, 같은 항 제4호)</p>
                <Bullets
                  items={[
                    "산타 통화: 아이 음성·영상, 산타 수첩 내용(아이 이름·나이·칭찬·약속·선물 힌트), 대화 내용",
                    "산타 편지: 아이 이름·나이, 편지 내용과 답장",
                  ]}
                />
              </Section>

              <Section title="2. 보관하지 않는 정보">
                <Bullets
                  items={[
                    "산타 통화의 음성·영상·대화 내용은 통화하는 동안에만 처리하며, 회사는 녹음·녹화하거나 보관하지 않습니다.",
                    "산타 수첩, 칭찬 도장, 통화 리포트, 하이라이트 영상은 이용자의 기기에만 저장되며 회사는 보관하지 않습니다.",
                  ]}
                />
              </Section>

              <Section title="3. 만 14세 미만 아동">
                <p>회원 가입과 결제는 만 19세 이상 보호자만 할 수 있으며, 아이는 회원이 아닙니다. 회사는 아이에게서 직접 정보를 받지 않고, 보호자가 입력하거나 보호자가 감독하는 통화·편지에서 서비스에 꼭 필요한 정보만 처리합니다. 아이 이름은 별명으로 입력할 수 있습니다.</p>
                <p>보호자는 언제든 아이 정보의 열람·삭제·처리 정지를 요청할 수 있습니다.</p>
              </Section>

              <Section title="4. 보유 기간과 파기">
                <p>회원 탈퇴 시 지체 없이 파기합니다. 다만 법령에 따라 아래 기록은 정해진 기간 동안 보관합니다.</p>
                <Bullets
                  items={[
                    "계약 또는 청약철회, 대금 결제와 재화 공급에 관한 기록: 5년 (전자상거래법)",
                    "소비자 불만 또는 분쟁 처리에 관한 기록: 3년 (전자상거래법)",
                    "로그인 기록: 3개월 (통신비밀보호법)",
                  ]}
                />
              </Section>

              <Section title="5. 처리위탁과 국외 이전">
                <p>
                  회사는 서비스 운영, 결제, 영상통화, 산타 대화·목소리·영상 생성을 외부 전문 업체에 맡기며, 이 중 일부 업체는 해외에서 정보를 처리합니다. 통화나 편지 기능을 이용하지 않으면 해당 업무의 업체로는 정보가 전달되지 않으며, 이 경우 그 기능을 이용할 수 없습니다. 국외 이전은 이용계약의 이행에 필요한 처리위탁으로서, 아래에 그 내용을 공개하여 진행합니다 (개인정보 보호법 제28조의8 제1항 제3호). 국외 업체로의 전송은 HTTPS(TLS) 등으로 암호화되며, 수탁자는 위탁 목적 외 보관·이용이 금지됩니다.
                </p>
                <details className="group rounded-xl bg-[#0E1628]/70 border border-[#F6E8C6]/10 p-3">
                  <summary className="cursor-pointer font-semibold text-[#F2DA9A] list-none flex items-center justify-between">
                    <span>업체 상세보기</span>
                    <span className="text-[10px] text-[#9B9384] group-open:hidden">펼치기</span>
                    <span className="text-[10px] text-[#9B9384] hidden group-open:inline">접기</span>
                  </summary>
                  <div className="mt-3 space-y-3">
                    <div className="space-y-1">
                      <p className="font-semibold text-[#F7F2E7]">처리위탁</p>
                      <Bullets items={DOMESTIC_PROCESSORS.map((p) => `${p.name}: ${p.task}`)} />
                    </div>
                    <div className="space-y-2">
                      <p className="font-semibold text-[#F7F2E7]">국외 이전</p>
                      {OVERSEAS_TRANSFERS.map((p) => (
                        <div key={p.name} className="rounded-lg border border-[#F6E8C6]/10 p-2.5 space-y-0.5">
                          <p className="font-semibold text-[#F7F2E7]">{p.name}</p>
                          <p>국가: {p.country} · 연락처: {p.contact}</p>
                          <p>항목: {p.items}</p>
                          <p>목적: {p.purpose}</p>
                          <p>시기·방법: {p.when}</p>
                          <p>보유: {p.retention}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                </details>
              </Section>

              <Section title="6. 이용자와 보호자의 권리">
                <p>
                  개인정보 열람·정정·삭제·처리 정지와 회원 탈퇴는 {emailContact || "고객센터 이메일"}로 요청할 수 있으며, 회원 계정 이메일로 보내 주시면 본인 또는 법정대리인임을 확인한 뒤 처리합니다.
                </p>
              </Section>

              <Section title="7. 쿠키">
                <p>로그인 유지에 필요한 쿠키만 쓰며, 광고·분석용 쿠키는 쓰지 않습니다.</p>
              </Section>

              <Section title="8. 안전성 확보 조치">
                <p>모든 전송 구간을 암호화하고, 회원·결제·편지 정보는 AES-256으로 암호화된 데이터베이스에 저장합니다. 접근 권한 제한, 관리자 인증 등 법령이 정한 보호 조치를 합니다.</p>
              </Section>

              <Section title="9. 개인정보 보호책임자">
                <Bullets
                  items={[
                    `성명: ${info?.privacyOfficer || "고객센터로 문의"}`,
                    `연락처: ${info?.privacyOfficerEmail || info?.email || "고객센터 이메일로 문의"}`,
                  ]}
                />
              </Section>
            </>
          )}

          {tab === "refund" && (
            <>
              <h1 className="font-story text-lg font-bold text-[#F7F2E7]">
                {SHOW_SUBSCRIPTIONS ? "환불 및 구독 해지 정책" : "환불 정책"}
              </h1>
              <p className="text-[11px] text-[#9B9384]">시행일 {POLICY_EFFECTIVE_DATE}</p>

              <Section title="1. 결제 후 7일 이내 (청약철회)">
                <Bullets
                  items={[
                    "사용하지 않았다면 전액 환불합니다.",
                    "일부 사용했다면 남은 이용분만큼 환불합니다. 이미 사용한 부분은 청약철회할 수 없습니다.",
                  ]}
                />
              </Section>

              <Section title="2. 결제 후 7일이 지난 뒤">
                <p>
                  이용 기간 안에 남은 이용분이 있으면, 남은 이용분 금액에서 위약금 10%를 뺀 금액을 환불합니다.
                </p>
              </Section>

              <Section title="3. 남은 이용분 계산">
                <Bullets
                  items={[
                    "남은 이용분은 통화 시간과 편지 중 더 많이 사용한 쪽을 기준으로 정합니다.",
                    "환불 금액 = 결제 금액 × 남은 비율 (7일이 지났으면 여기서 10% 공제), 1원 미만은 버립니다.",
                    "예: 9,900원 10분권에서 6분을 쓰고 편지는 쓰지 않았다면, 7일 이내 3,960원, 7일 이후 3,564원입니다.",
                    "예: 23,900원 30분권에서 편지 3통을 모두 썼다면 남은 이용분이 없어 환불되지 않습니다.",
                  ]}
                />
              </Section>

              <Section title="4. 환불하지 않는 경우">
                <Bullets
                  items={[
                    "이용 기간이 지나 소멸한 이용분",
                    "무료 또는 이벤트로 받은 이용분",
                    "통화 중인 경우 (통화를 마친 뒤 신청)",
                  ]}
                />
                <p>환불하면 해당 이용권의 남은 통화 시간, 편지, 특전이 모두 회수됩니다.</p>
              </Section>

              {SHOW_SUBSCRIPTIONS && (
                <Section title="정기 구독 해지">
                  <p>
                    다음 결제일 전에 구독 관리 화면에서 자동 갱신을 해지할 수 있으며, 해지 후에도 이미 결제한 기간이 끝날 때까지 이용할 수 있습니다.
                  </p>
                </Section>
              )}

              <Section title="5. 회사 책임의 장애와 결제 오류">
                <p>
                  회사의 장애로 통화를 정상적으로 이용하지 못했거나, 중복 결제·미지급이 있었다면 {emailContact || "고객센터 이메일"}로 알려 주세요. 확인 후 이용 시간을 다시 지급하거나 해당 결제를 전액 환불합니다.
                </p>
              </Section>

              <Section title="6. 신청 방법과 처리 기간">
                <p>
                  스토어 &gt; 구매 내역에서 예상 환불 금액을 확인하고 신청하거나, {emailContact || "고객센터 이메일"}로 요청할 수 있습니다. 환불은 신청일로부터 3영업일 이내에 결제 취소로 처리하며, 카드사에 따라 반영까지 며칠 더 걸릴 수 있습니다.
                </p>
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
