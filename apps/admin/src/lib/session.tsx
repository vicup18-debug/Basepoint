"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { AdminSessionDto } from "@sidi/shared";
import { api } from "./api";

const BRANCH_KEY = "sidi.admin.branch";

interface AdminContextValue {
  session: AdminSessionDto;
  /** The branch switcher: a branch id, or null for "All branches" (main admin only). */
  branch: string | null;
  branchLabel: string;
  setBranch: (id: string | null) => void;
  /** Re-reads the sidebar counts (new orders, unread alerts). */
  refresh: () => Promise<void>;
  isMain: boolean;
}

const AdminContext = createContext<AdminContextValue | null>(null);

export function useAdmin(): AdminContextValue {
  const value = useContext(AdminContext);
  if (!value) throw new Error("useAdmin outside AdminProvider");
  return value;
}

/** Loads the signed-in staff member; sends anyone else to "Staff sign in". */
export function AdminProvider({ children, fallback }: { children: ReactNode; fallback: ReactNode }) {
  const router = useRouter();
  const [session, setSession] = useState<AdminSessionDto | null>(null);
  const [branch, setBranchState] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setSession(await api.me());
    } catch {
      // 401s raise "sidi:signed-out" (handled below); other errors keep the last session.
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    api
      .me()
      .then((me) => {
        if (cancelled) return;
        setSession(me);
        let saved: string | null = null;
        try {
          saved = window.localStorage.getItem(BRANCH_KEY);
        } catch {
          saved = null;
        }
        const allowed = me.branches.map((b) => b.id);
        // Branch managers always work in their own branch; the main admin can pick "All branches".
        if (!me.staff.isMainAdmin) setBranchState(saved && allowed.includes(saved) ? saved : (allowed[0] ?? null));
        else setBranchState(saved && allowed.includes(saved) ? saved : null);
      })
      .catch(() => !cancelled && router.replace("/sign-in"));
    const signedOut = () => router.replace("/sign-in");
    window.addEventListener("sidi:signed-out", signedOut);
    return () => {
      cancelled = true;
      window.removeEventListener("sidi:signed-out", signedOut);
    };
  }, [router]);

  const setBranch = useCallback((id: string | null) => {
    setBranchState(id);
    try {
      if (id) window.localStorage.setItem(BRANCH_KEY, id);
      else window.localStorage.removeItem(BRANCH_KEY);
    } catch {
      // Private mode: the choice lasts until reload.
    }
  }, []);

  const value = useMemo<AdminContextValue | null>(() => {
    if (!session) return null;
    const label = branch ? (session.branches.find((b) => b.id === branch)?.name ?? "Branch") : "All branches";
    return { session, branch, branchLabel: label, setBranch, refresh, isMain: session.staff.isMainAdmin };
  }, [session, branch, setBranch, refresh]);

  if (!value) return <>{fallback}</>;
  return <AdminContext.Provider value={value}>{children}</AdminContext.Provider>;
}
