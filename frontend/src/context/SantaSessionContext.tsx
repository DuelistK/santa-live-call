"use client";
// 다자녀 프로필, 산타 수첩, 칭찬 도장판, 통화 히스토리 및 하이라이트 녹화 영상을 관리하는 전역 컨텍스트

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { ChildProfile, SantaReportData, SecretSantaNote } from "@/types/santa";
import { DEFAULT_AVATAR_PROVIDER } from "@/lib/features";

const STORAGE_PROFILES_KEY = "santa_mvp_profiles_v3";
const STORAGE_ACTIVE_PROFILE_KEY = "santa_mvp_active_profile_v3";
const STORAGE_REPORT_KEY = "santa_mvp_report_v2";
const STORAGE_AVATAR_DEFAULT_MIGRATED_KEY = "santa_avatar_default_v2_loop";
const SESSION_PARENT_UNLOCK_KEY = "santa_parent_unlocked_v1";
const SESSION_COMMERCE_CACHE_KEY = "santa_commerce_status_v3";

export interface CachedCommerceStatus {
  loaded: boolean;
  hasPremiumContent: boolean;
  hasPaidPass: boolean;
  /** 30분(1800초) 이상 유료 구매자 전용: 산타 육아 치트키 영상 6종 무제한 */
  hasParentingClips: boolean;
  /** 환불되지 않은 누적 유료 구매(및 관리자 지급) 통화 시간(초) — 30분 업셀 게이지 표시용 */
  totalPaidSeconds: number;
  availableSeconds: number;
  availableCalls: number;
  availableLetters: number;
  letterThemeRank: number;
}

export const DEFAULT_SANTA_NOTE: SecretSantaNote = {
  childName: "",
  childAge: "6",
  praise: "올해도 건강하고 밝게 자라며 친구들과 사이좋게 지낸 일",
  mission: "밤에 일찍 잠자리에 들고 스스로 깨끗이 양치질하기",
  giftHint: "크리스마스 깜짝 선물",
  avatarProvider: DEFAULT_AVATAR_PROVIDER,
};

export const DEFAULT_SANTA_REPORT: SantaReportData = {
  id: "report-default",
  createdAt: new Date().toISOString(),
  childName: "우리 아이",
  callDurationSec: 65,
  detectedGifts: ["크리스마스 깜짝 선물"],
  conversationSummary:
    "산타할아버지가 올 한 해 건강하고 밝게 자란 모습을 따뜻하게 칭찬해 주었고, 크리스마스에 받고 싶은 선물과 소원에 대해 즐겁게 이야기를 나누었습니다.",
  missionPromise:
    "오늘부터 밤에 일찍 잠자리에 들고 스스로 양치질을 깨끗이 하기로 산타할아버지와 약속했습니다.",
  santaComment:
    "호호호! 산타할아버지 목소리에 귀 기울이며 씩씩하게 대답해 주었답니다. 따뜻한 크리스마스 보내세요!",
  transcript: [
    {
      id: "t-1",
      speaker: "santa",
      text: "호호호! 안녕! 북극 산타 마을에서 산타할아버지가 전화했단다! 올해도 건강하고 씩씩하게 잘 지냈다고 마법 수첩에 다 적혀 있더구나!",
      timestamp: "00:03",
    },
    {
      id: "t-2",
      speaker: "child",
      text: "우와 산타할아버지 안녕하세요! 저 양치질도 잘했어요!",
      timestamp: "00:12",
    },
    {
      id: "t-3",
      speaker: "santa",
      text: "허허허, 정말 기특하구나! 우리 오늘부터 밤에 일찍 자고 양치질도 스스로 깨끗이 하기로 할아버지랑 손가락 걸고 약속할 수 있겠니?",
      timestamp: "00:22",
    },
  ],
};

const INITIAL_PROFILE: ChildProfile = {
  id: "child-1",
  note: DEFAULT_SANTA_NOTE,
  habitStamps: [],
  reports: [],
};

interface SantaSessionContextValue {
  isHydrated: boolean;
  note: SecretSantaNote;
  setNote: (next: SecretSantaNote) => void;
  report: SantaReportData;
  setReport: React.Dispatch<React.SetStateAction<SantaReportData>>;
  profiles: ChildProfile[];
  activeProfileId: string;
  switchProfile: (profileId: string) => void;
  addChildProfile: () => void;
  removeChildProfile: (profileId: string) => void;
  habitStamps: string[];
  toggleHabitStamp: (slotId: string) => void;
  resetHabitStamps: () => void;
  callHistory: SantaReportData[];
  appendReportToHistory: (newReport: SantaReportData) => void;
  updateReportInHistory: (updatedReport: SantaReportData) => void;
  saveNextCallMemo: (memo: string) => void;
  parentUnlocked: boolean;
  unlockParentGate: () => void;
  lockParentGate: () => void;
  recordedVideoUrl: string | null;
  recordedVideoExt: string;
  recordedVideoProfileId: string | null;
  setRecordedVideo: (url: string | null, ext?: string, profileId?: string) => void;
  commerceStatus: CachedCommerceStatus;
  refreshCommerceStatus: () => Promise<void>;
}

const DEFAULT_COMMERCE_STATUS: CachedCommerceStatus = {
  loaded: false,
  hasPremiumContent: false,
  hasPaidPass: false,
  hasParentingClips: false,
  totalPaidSeconds: 0,
  availableSeconds: 0,
  availableCalls: 0,
  availableLetters: 0,
  letterThemeRank: 0,
};

function hasMeaningfulProfileData(list: ChildProfile[]): boolean {
  if (list.length > 1) return true;
  return list.some(
    (p) =>
      (Boolean(p.note.childName?.trim()) && p.note.childName.trim() !== "우리 아이") ||
      p.habitStamps.length > 0 ||
      p.reports.length > 0
  );
}

function mergeProfiles(server: ChildProfile[], local: ChildProfile[]): ChildProfile[] {
  if (server.length === 0) return local;
  if (!hasMeaningfulProfileData(local)) return server;

  const byId = new Map<string, ChildProfile>();
  for (const sp of server) byId.set(sp.id, sp);

  for (const lp of local) {
    const sp = byId.get(lp.id);
    if (!sp) {
      if (hasMeaningfulProfileData([lp])) {
        byId.set(lp.id, lp);
      }
      continue;
    }
    const localHasName = Boolean(lp.note.childName?.trim() && lp.note.childName !== "우리 아이");
    const serverHasName = Boolean(sp.note.childName?.trim() && sp.note.childName !== "우리 아이");
    const mergedStamps = Array.from(new Set([...sp.habitStamps, ...lp.habitStamps])).slice(0, 20);
    const reportMap = new Map<string, SantaReportData>();
    [...sp.reports, ...lp.reports].forEach((r, idx) => {
      const key = r.id || `${r.createdAt || "rep"}-${idx}`;
      const existing = reportMap.get(key);
      if (!existing || (r.aiEnhanced && !existing.aiEnhanced)) {
        reportMap.set(key, r);
      }
    });
    const mergedReports = Array.from(reportMap.values())
      .sort((a, b) => (a.createdAt || "").localeCompare(b.createdAt || ""))
      .slice(-10);

    byId.set(lp.id, {
      id: lp.id,
      note: localHasName ? lp.note : serverHasName ? sp.note : lp.note,
      habitStamps: mergedStamps,
      reports: mergedReports,
    });
  }

  return Array.from(byId.values()).slice(0, 10);
}

const SantaSessionContext = createContext<SantaSessionContextValue | undefined>(undefined);

export function SantaSessionProvider({ children }: { children: React.ReactNode }) {
  const [isHydrated, setIsHydrated] = useState(false);
  const [profiles, setProfiles] = useState<ChildProfile[]>([INITIAL_PROFILE]);
  const [activeProfileId, setActiveProfileId] = useState<string>(INITIAL_PROFILE.id);
  const [report, setReportState] = useState<SantaReportData>(DEFAULT_SANTA_REPORT);
  const [parentUnlocked, setParentUnlocked] = useState<boolean>(false);
  const [recordedVideoUrl, setRecordedVideoUrl] = useState<string | null>(null);
  const [recordedVideoExt, setRecordedVideoExt] = useState<string>("webm");
  const [recordedVideoProfileId, setRecordedVideoProfileId] = useState<string | null>(null);
  const [commerceStatus, setCommerceStatus] = useState<CachedCommerceStatus>(DEFAULT_COMMERCE_STATUS);
  const memberSyncEnabledRef = useRef(false);
  const syncSaveTimerRef = useRef<number | null>(null);
  const profilesRef = useRef<ChildProfile[]>([INITIAL_PROFILE]);
  const activeProfileIdRef = useRef<string>(INITIAL_PROFILE.id);

  useEffect(() => {
    profilesRef.current = profiles;
  }, [profiles]);

  useEffect(() => {
    activeProfileIdRef.current = activeProfileId;
  }, [activeProfileId]);

  const scheduleServerProfileSave = useCallback(
    (nextProfiles: ChildProfile[], nextActiveId: string) => {
      if (!memberSyncEnabledRef.current || typeof window === "undefined") return;
      if (syncSaveTimerRef.current !== null) {
        window.clearTimeout(syncSaveTimerRef.current);
      }
      syncSaveTimerRef.current = window.setTimeout(() => {
        syncSaveTimerRef.current = null;
        void fetch("/api/profiles", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            profiles: nextProfiles,
            activeProfileId: nextActiveId,
          }),
        }).catch(() => {});
      }, 600);
    },
    []
  );

  const syncProfilesFromServer = useCallback(async () => {
    try {
      const res = await fetch("/api/profiles", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as {
        synced?: boolean;
        profiles?: ChildProfile[] | null;
        activeProfileId?: string | null;
      };
      if (!data?.synced) {
        memberSyncEnabledRef.current = false;
        return;
      }
      memberSyncEnabledRef.current = true;
      const serverProfiles = Array.isArray(data.profiles) ? data.profiles : [];
      const localProfiles = profilesRef.current;

      if (serverProfiles.length === 0) {
        if (hasMeaningfulProfileData(localProfiles)) {
          scheduleServerProfileSave(localProfiles, activeProfileIdRef.current);
        }
        return;
      }

      const merged = mergeProfiles(serverProfiles, localProfiles);
      const nextActive =
        data.activeProfileId && merged.some((p) => p.id === data.activeProfileId)
          ? data.activeProfileId
          : merged.some((p) => p.id === activeProfileIdRef.current)
          ? activeProfileIdRef.current
          : merged[0].id;

      setProfiles(merged);
      setActiveProfileId(nextActive);
      try {
        window.localStorage.setItem(STORAGE_PROFILES_KEY, JSON.stringify(merged));
        window.localStorage.setItem(STORAGE_ACTIVE_PROFILE_KEY, nextActive);
      } catch {
        // ignore
      }

      if (JSON.stringify(merged) !== JSON.stringify(serverProfiles)) {
        scheduleServerProfileSave(merged, nextActive);
      }
    } catch {
      // ignore network errors
    }
  }, [scheduleServerProfileSave]);

  const refreshCommerceStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/commerce/me", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as {
        balance?: {
          availableSeconds?: number;
          availableCalls?: number;
          availableLetters?: number;
          letterThemeRank?: number;
          hasPremiumContent?: boolean;
        };
        orders?: Array<{
          status?: string;
          productSnapshot?: { grantSeconds?: number };
        }>;
        entitlements?: Array<{
          status?: string;
          sourceType?: string;
          grantedSeconds?: number;
        }>;
      };
      const hasPremiumContent = Boolean(data?.balance?.hasPremiumContent);
      const paidOrders = Array.isArray(data?.orders)
        ? data.orders.filter((o) => o.status === "paid")
        : [];
      const adminGrants = Array.isArray(data?.entitlements)
        ? data.entitlements.filter(
            (e) => e.status === "active" && e.sourceType === "admin_grant"
          )
        : [];
      const hasPaidPass = Boolean(
        hasPremiumContent || paidOrders.length > 0 || adminGrants.length > 0
      );
      const orderSeconds = paidOrders.reduce(
        (sum, o) => sum + Math.max(0, Number(o.productSnapshot?.grantSeconds || 0)),
        0
      );
      const adminGrantSeconds = adminGrants.reduce(
        (sum, e) => sum + Math.max(0, Number(e.grantedSeconds || 0)),
        0
      );
      const totalPaidSeconds = orderSeconds + adminGrantSeconds;
      const letterThemeRank = Number(data?.balance?.letterThemeRank || 0);
      const hasParentingClips = Boolean(letterThemeRank >= 2 || totalPaidSeconds >= 1800);
      const next: CachedCommerceStatus = {
        loaded: true,
        hasPremiumContent,
        hasPaidPass,
        hasParentingClips,
        totalPaidSeconds,
        availableSeconds: Number(data?.balance?.availableSeconds || 0),
        availableCalls: Number(data?.balance?.availableCalls || 0),
        availableLetters: Number(data?.balance?.availableLetters || 0),
        letterThemeRank,
      };
      setCommerceStatus(next);
      try {
        window.sessionStorage.setItem(SESSION_COMMERCE_CACHE_KEY, JSON.stringify(next));
        // 결제·환불·로그인 상태가 바뀌었을 때 편지·마이 탭 캐시도 최신화되도록 비운다
        window.sessionStorage.removeItem("santa_my_summary_cache_v1");
        for (let i = window.sessionStorage.length - 1; i >= 0; i--) {
          const key = window.sessionStorage.key(i);
          if (key && key.startsWith("santa_letters_cache_v1_")) {
            window.sessionStorage.removeItem(key);
          }
        }
      } catch {
        // ignore
      }
      // 회원 계정이면 비밀 수첩·별 도장·리포트도 서버 DB와 자동 동기화
      void syncProfilesFromServer();
    } catch {
      setCommerceStatus((prev) => (prev.loaded ? prev : { ...prev, loaded: true }));
    }
  }, [syncProfilesFromServer]);

  useEffect(() => {
    try {
      const savedProfiles = window.localStorage.getItem(STORAGE_PROFILES_KEY);
      if (savedProfiles) {
        const parsed = JSON.parse(savedProfiles) as ChildProfile[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          // 기본 아바타가 anam -> loop로 바뀐 직후, 기존 브라우저에 저장된 구 기본값도 1회만 새 기본값으로 전환한다
          const migrated = window.localStorage.getItem(STORAGE_AVATAR_DEFAULT_MIGRATED_KEY) === "1";
          if (!migrated) {
            const nextProfiles = parsed.map((p) => ({
              ...p,
              note: {
                ...p.note,
                avatarProvider: DEFAULT_AVATAR_PROVIDER,
              },
            }));
            window.localStorage.setItem(STORAGE_PROFILES_KEY, JSON.stringify(nextProfiles));
            window.localStorage.setItem(STORAGE_AVATAR_DEFAULT_MIGRATED_KEY, "1");
            setProfiles(nextProfiles);
          } else {
            setProfiles(parsed);
          }
        }
      } else {
        window.localStorage.setItem(STORAGE_AVATAR_DEFAULT_MIGRATED_KEY, "1");
      }
      const savedActiveId = window.localStorage.getItem(STORAGE_ACTIVE_PROFILE_KEY);
      if (savedActiveId) {
        setActiveProfileId(savedActiveId);
      }
      const savedReport = window.localStorage.getItem(STORAGE_REPORT_KEY);
      if (savedReport) {
        const parsedReport = JSON.parse(savedReport) as SantaReportData;
        setReportState(parsedReport);
      }
      const unlocked = window.sessionStorage.getItem(SESSION_PARENT_UNLOCK_KEY) === "1";
      setParentUnlocked(unlocked);
      const cachedCommerce = window.sessionStorage.getItem(SESSION_COMMERCE_CACHE_KEY);
      if (cachedCommerce) {
        const parsedCommerce = JSON.parse(cachedCommerce) as Partial<CachedCommerceStatus>;
        if (parsedCommerce && typeof parsedCommerce.hasPremiumContent === "boolean") {
          setCommerceStatus({
            loaded: true,
            hasPremiumContent: Boolean(parsedCommerce.hasPremiumContent),
            hasPaidPass: Boolean(parsedCommerce.hasPaidPass),
            hasParentingClips: Boolean(parsedCommerce.hasParentingClips),
            totalPaidSeconds: Number(parsedCommerce.totalPaidSeconds || 0),
            availableSeconds: Number(parsedCommerce.availableSeconds || 0),
            availableCalls: Number(parsedCommerce.availableCalls || 0),
            availableLetters: Number(parsedCommerce.availableLetters || 0),
            letterThemeRank: Number(parsedCommerce.letterThemeRank || 0),
          });
        }
      }
    } catch {
      // ignore storage errors
    } finally {
      setIsHydrated(true);
    }
    // 앱 최초 진입 시 한 번만 불러오고, 이후 탭 전환에서는 즉시 캐시 값을 쓰도록 유지
    void refreshCommerceStatus();
  }, [refreshCommerceStatus]);

  const updateProfiles = (
    updater: (prev: ChildProfile[]) => ChildProfile[],
    nextActiveId?: string
  ) => {
    setProfiles((prev) => {
      const nextProfiles = updater(prev);
      const resolvedActiveId = nextActiveId || activeProfileIdRef.current;
      try {
        window.localStorage.setItem(STORAGE_PROFILES_KEY, JSON.stringify(nextProfiles));
        if (nextActiveId) {
          window.localStorage.setItem(STORAGE_ACTIVE_PROFILE_KEY, nextActiveId);
        }
      } catch {
        // ignore
      }
      scheduleServerProfileSave(nextProfiles, resolvedActiveId);
      return nextProfiles;
    });
  };

  const activeProfile =
    profiles.find((p) => p.id === activeProfileId) || profiles[0] || INITIAL_PROFILE;

  const lastReport =
    activeProfile.reports.length > 0
      ? activeProfile.reports[activeProfile.reports.length - 1]
      : null;

  const enrichedNote: SecretSantaNote = {
    ...activeProfile.note,
    previousMemory: {
      callCount: activeProfile.reports.length,
      lastCallDate: lastReport?.createdAt || "",
      lastGifts: lastReport?.detectedGifts || [],
      // 약속이 확인된 통화의 문장만 다음 통화의 기억으로 넘긴다
      lastPromise:
        (lastReport?.promiseStatus === "committed" && lastReport.missionPromise) ||
        activeProfile.note.mission,
      nextCallHook: activeProfile.note.nextCallMemo || lastReport?.nextCallHook || "",
      stampsCollected: activeProfile.habitStamps.length,
    },
  };

  const setNote = (next: SecretSantaNote) => {
    const targetId = activeProfile.id;
    updateProfiles((prev) => prev.map((p) => (p.id === targetId ? { ...p, note: next } : p)));
  };

  const switchProfile = (profileId: string) => {
    setActiveProfileId(profileId);
    try {
      window.localStorage.setItem(STORAGE_ACTIVE_PROFILE_KEY, profileId);
    } catch {
      // ignore
    }
    scheduleServerProfileSave(profilesRef.current, profileId);
  };

  const addChildProfile = () => {
    const newId = `child-${Date.now()}`;
    const newProf: ChildProfile = {
      id: newId,
      note: { ...DEFAULT_SANTA_NOTE },
      habitStamps: [],
      reports: [],
    };
    setActiveProfileId(newId);
    updateProfiles((prev) => [...prev, newProf], newId);
  };

  const removeChildProfile = (profileId: string) => {
    setProfiles((prev) => {
      if (prev.length <= 1) return prev;
      const filtered = prev.filter((p) => p.id !== profileId);
      const nextActive = filtered[0].id;
      setActiveProfileId(nextActive);
      try {
        window.localStorage.setItem(STORAGE_PROFILES_KEY, JSON.stringify(filtered));
        window.localStorage.setItem(STORAGE_ACTIVE_PROFILE_KEY, nextActive);
      } catch {
        // ignore
      }
      scheduleServerProfileSave(filtered, nextActive);
      return filtered;
    });
  };

  const toggleHabitStamp = (slotId: string) => {
    const targetId = activeProfile.id;
    updateProfiles((prev) =>
      prev.map((p) => {
        if (p.id !== targetId) return p;
        const exists = p.habitStamps.includes(slotId);
        const nextStamps = exists
          ? p.habitStamps.filter((id) => id !== slotId)
          : [...p.habitStamps, slotId];
        return { ...p, habitStamps: nextStamps };
      })
    );
  };

  const resetHabitStamps = () => {
    const targetId = activeProfile.id;
    updateProfiles((prev) =>
      prev.map((p) => (p.id === targetId ? { ...p, habitStamps: [] } : p))
    );
  };

  const appendReportToHistory = (newReport: SantaReportData) => {
    const stampedReport: SantaReportData = {
      ...newReport,
      id: newReport.id || `rep-${Date.now()}`,
      createdAt: newReport.createdAt || new Date().toISOString(),
    };
    const targetId = activeProfile.id;
    updateProfiles((prev) =>
      prev.map((p) =>
        p.id === targetId
          ? { ...p, reports: [...p.reports.slice(-9), stampedReport] }
          : p
      )
    );
  };

  const updateReportInHistory = useCallback((updatedReport: SantaReportData) => {
    if (!updatedReport.id) return;
    const targetProfileId = activeProfileIdRef.current;
    setProfiles((prev) => {
      let changed = false;
      const nextProfiles = prev.map((p) => {
        if (p.id !== targetProfileId) return p;
        const nextReports = p.reports.map((r) => {
          if (r.id !== updatedReport.id) return r;
          changed = true;
          return { ...r, ...updatedReport };
        });
        return changed ? { ...p, reports: nextReports } : p;
      });
      if (!changed) return prev;
      try {
        window.localStorage.setItem(STORAGE_PROFILES_KEY, JSON.stringify(nextProfiles));
      } catch {
        // ignore
      }
      scheduleServerProfileSave(nextProfiles, targetProfileId);
      return nextProfiles;
    });
  }, [scheduleServerProfileSave]);

  const saveNextCallMemo = useCallback((memo: string) => {
    const cleaned = memo.trim().slice(0, 160);
    const targetProfileId = activeProfileIdRef.current;
    setProfiles((prev) => {
      const nextProfiles = prev.map((p) =>
        p.id === targetProfileId
          ? { ...p, note: { ...p.note, nextCallMemo: cleaned || undefined } }
          : p
      );
      try {
        window.localStorage.setItem(STORAGE_PROFILES_KEY, JSON.stringify(nextProfiles));
      } catch {
        // ignore
      }
      scheduleServerProfileSave(nextProfiles, targetProfileId);
      return nextProfiles;
    });
  }, [scheduleServerProfileSave]);

  const setReport: React.Dispatch<React.SetStateAction<SantaReportData>> = (updater) => {
    setReportState((prev) => {
      const resolved = typeof updater === "function" ? updater(prev) : updater;
      try {
        window.localStorage.setItem(STORAGE_REPORT_KEY, JSON.stringify(resolved));
      } catch {
        // ignore
      }
      return resolved;
    });
  };

  const unlockParentGate = () => {
    setParentUnlocked(true);
    try {
      window.sessionStorage.setItem(SESSION_PARENT_UNLOCK_KEY, "1");
    } catch {
      // ignore
    }
  };

  const lockParentGate = () => {
    setParentUnlocked(false);
    try {
      window.sessionStorage.removeItem(SESSION_PARENT_UNLOCK_KEY);
    } catch {
      // ignore
    }
  };

  const setRecordedVideo = (url: string | null, ext = "webm", profileId?: string) => {
    setRecordedVideoUrl((prevUrl) => {
      if (prevUrl && prevUrl !== url) {
        try {
          URL.revokeObjectURL(prevUrl);
        } catch {
          // ignore
        }
      }
      return url;
    });
    setRecordedVideoExt(ext);
    setRecordedVideoProfileId(url ? profileId ?? activeProfile.id : null);
  };

  return (
    <SantaSessionContext.Provider
      value={{
        isHydrated,
        note: enrichedNote,
        setNote,
        report,
        setReport,
        profiles,
        activeProfileId: activeProfile.id,
        switchProfile,
        addChildProfile,
        removeChildProfile,
        habitStamps: activeProfile.habitStamps,
        toggleHabitStamp,
        resetHabitStamps,
        callHistory: activeProfile.reports,
        appendReportToHistory,
        updateReportInHistory,
        saveNextCallMemo,
        parentUnlocked,
        unlockParentGate,
        lockParentGate,
        recordedVideoUrl,
        recordedVideoExt,
        recordedVideoProfileId,
        setRecordedVideo,
        commerceStatus,
        refreshCommerceStatus,
      }}
    >
      {children}
    </SantaSessionContext.Provider>
  );
}

export function useSantaSession() {
  const ctx = useContext(SantaSessionContext);
  if (!ctx) {
    throw new Error("useSantaSession must be used within SantaSessionProvider");
  }
  return ctx;
}
