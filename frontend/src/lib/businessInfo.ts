// 사업자 정보(법정 표시 사항)를 환경변수에서 읽어 오는 서버 전용 설정 (실제 값은 저장소에 두지 않음)

/** 홈페이지 하단·정책 화면에 표시하는 공개 사업자 정보. 값이 없는 항목은 화면에 표시하지 않는다 */
export interface BusinessInfo {
  /** 상호 (사업자등록증 표기 그대로) */
  name: string;
  /** 대표자 성명 */
  representative: string;
  /** 사업자등록번호 (000-00-00000) */
  registrationNumber: string;
  /** 사업장 주소 */
  address: string;
  /** 통신판매업 신고번호, 또는 면제 시 표시할 문구 */
  mailOrderReport: string;
  /** 고객센터 전화번호 */
  phone: string;
  /** 고객센터 이메일 */
  email: string;
  /** 호스팅서비스 제공자 상호 */
  hostingProvider: string;
  /** 개인정보 보호책임자 성명 (개인정보처리방침에만 표시) */
  privacyOfficer: string;
  /** 개인정보 보호책임자 연락처 이메일 (없으면 고객센터 이메일) */
  privacyOfficerEmail: string;
  /** 공정거래위원회 사업자정보 공개페이지 등 사업자정보 확인 링크 (있을 때만) */
  infoCheckUrl: string;
  /** 서비스 공개 주소 */
  siteUrl: string;
}

function readEnv(name: string): string {
  const value = process.env[name]?.trim() || "";
  return value.startsWith("your_") ? "" : value;
}

/** 서버(레이아웃)에서만 호출한다. 공개 정보이므로 클라이언트에 그대로 내려도 된다 */
export function getBusinessInfo(): BusinessInfo {
  const email = readEnv("BUSINESS_EMAIL");
  return {
    name: readEnv("BUSINESS_NAME"),
    representative: readEnv("BUSINESS_REPRESENTATIVE"),
    registrationNumber: readEnv("BUSINESS_REGISTRATION_NUMBER"),
    address: readEnv("BUSINESS_ADDRESS"),
    mailOrderReport: readEnv("BUSINESS_MAIL_ORDER_REPORT"),
    phone: readEnv("BUSINESS_PHONE"),
    email,
    hostingProvider: readEnv("BUSINESS_HOSTING_PROVIDER"),
    privacyOfficer: readEnv("BUSINESS_PRIVACY_OFFICER"),
    privacyOfficerEmail: readEnv("BUSINESS_PRIVACY_OFFICER_EMAIL") || email,
    infoCheckUrl: readEnv("BUSINESS_INFO_CHECK_URL"),
    siteUrl: readEnv("BUSINESS_SITE_URL"),
  };
}

/** 검색엔진·공유 미리보기에 쓰는 사이트 주소 (끝의 / 제외). 환경변수가 없으면 운영 주소 */
export function getSiteUrl(): string {
  return (readEnv("BUSINESS_SITE_URL") || "https://santaring.app").replace(/\/+$/, "");
}
