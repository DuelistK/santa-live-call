"use client";
// 서버 레이아웃이 읽은 사업자 정보를 화면 어디서나 쓰도록 내려 주는 Context

import React, { createContext, useContext } from "react";
import type { BusinessInfo } from "@/lib/businessInfo";

const BusinessInfoContext = createContext<BusinessInfo | null>(null);

export function BusinessInfoProvider({
  value,
  children,
}: {
  value: BusinessInfo;
  children: React.ReactNode;
}) {
  return <BusinessInfoContext.Provider value={value}>{children}</BusinessInfoContext.Provider>;
}

export function useBusinessInfo(): BusinessInfo | null {
  return useContext(BusinessInfoContext);
}
