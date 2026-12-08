"use client";
// 이용약관 · 개인정보처리방침 · 환불 및 구독 해지 정책 안내 화면

import React, { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { NorthPoleBackdrop } from "@/components/NorthPoleBackdrop";
import { BusinessFooter } from "@/components/BusinessFooter";
import { SHOW_SUBSCRIPTIONS } from "@/lib/features";

type LegalTab = "terms" | "privacy" | "refund";

function LegalContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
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

        <article className="rounded-[22px] bg-[#121C30]/95 border border-[#F6E8C6]/10 p-5 space-y-4 text-xs text-[#C9C1B0] leading-relaxed">
          {tab === "terms" && (
            <>
              <h1 className="font-story text-lg font-bold text-[#F7F2E7]">
                서비스 이용약관
              </h1>
              <p>
                본 서비스(Santa Live Call)는 보호자의 동의 및 감독하에 아동이 AI 산타 캐릭터와 실시간 음성·영상 통화, 편지, 산타 추적, 추억 기록 기능을 체험할 수 있도록 제공합니다.
              </p>
              <p>
                {SHOW_SUBSCRIPTIONS
                  ? "모든 유료 이용권(일회성 이용권, 정기 구독, 시즌 패스) 구매 및 구독 관리는 보호자 확인 절차를 거쳐야 하며, 상품 가격 및 제공 시간은 서버에 게시된 최신 정책을 따릅니다."
                  : "모든 유료 이용권(일회성 이용권, 시즌 패스) 구매는 보호자 확인 절차를 거쳐야 하며, 상품 가격 및 제공 시간은 서버에 게시된 최신 정책을 따릅니다."}
              </p>
              <p>
                영상통화 이용 시간은 실제 산타와 대화가 시작된 시점부터 서버 기준으로 측정되며, 네트워크 장애나 연결 실패로 대화가 시작되지 않은 경우에는 차감되지 않습니다.
              </p>
            </>
          )}

          {tab === "privacy" && (
            <>
              <h1 className="font-story text-lg font-bold text-[#F7F2E7]">
                개인정보처리방침
              </h1>
              <p>
                회사는 아동의 개인정보를 보호하기 위해 최소한의 정보(아이 닉네임/이름, 연령대, 보호자가 입력한 칭찬·약속 메모)만 처리합니다.
              </p>
              <p>
                <strong className="text-[#EDD18B]">결제 정보 비저장 원칙:</strong>{" "}
                회사는 신용카드 번호, 유효기간, CVC 등 민감한 결제 수단 정보를 서비스 서버나 로그에 직접 저장하지 않으며, 인증된 PG사 및 앱스토어 결제 토큰/거래 식별자만 안전하게 보관합니다.
              </p>
              <p>
                통화 하이라이트 영상은 사용자의 기기 브라우저 내에서 생성되며, 보호자가 원할 때 직접 저장하거나 삭제할 수 있습니다.
              </p>
            </>
          )}

          {tab === "refund" && (
            <>
              <h1 className="font-story text-lg font-bold text-[#F7F2E7]">
                {SHOW_SUBSCRIPTIONS ? "환불 및 구독 해지 정책" : "환불 정책"}
              </h1>
              <p>
                <strong className="text-[#F7F2E7]">1. 일회성 이용권 및 시즌 패스:</strong>{" "}
                결제일로부터 7일 이내 미사용 상태인 경우 전액 환불이 가능하며, 환불 승인 시 지급된 미사용 통화 시간 및 횟수는 즉시 회수됩니다.
              </p>
              {SHOW_SUBSCRIPTIONS && (
              <p>
                <strong className="text-[#F7F2E7]">2. 정기 구독 해지:</strong>{" "}
                보호자는 다음 결제 예정일 이전 언제든지 구독 관리 화면(또는 iOS/Android 스토어 구독 관리)에서 자동 갱신을 해지할 수 있으며, 해지 후에도 현재 결제 기간 만료일까지 남은 혜택을 이용할 수 있습니다.
              </p>
              )}
              <p>
                <strong className="text-[#F7F2E7]">{SHOW_SUBSCRIPTIONS ? "3" : "2"}. 연결 오류 보상:</strong>{" "}
                서버 또는 통신 오류로 산타와 실제 대화가 시작되지 않은 통화 세션은 자동으로 0초 정산되어 잔여 시간이 차감되지 않습니다.
              </p>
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
