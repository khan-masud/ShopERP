"use client";

import { createContext, useContext } from "react";
import type { AppUser } from "@/types/auth";

type PermissionFlags = { can_view: boolean; can_add: boolean; can_edit: boolean; can_delete: boolean };
export type PermissionMap = Record<string, PermissionFlags>;
type Session = { user: AppUser; permissionMap: PermissionMap };

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children, ...session }: Session & { children: React.ReactNode }) {
  return <SessionContext value={session}>{children}</SessionContext>;
}

/** Who is signed in, for every page behind the sign-in. The server checks again. */
export function useSession() {
  const session = useContext(SessionContext);
  if (!session) {
    throw new Error("useSession needs a page behind the sign-in");
  }

  const { user, permissionMap } = session;
  return {
    user,
    isAdmin: user.role === "admin",
    can: (moduleKey: string, action: "view" | "add" | "edit" | "delete") =>
      user.role === "admin" || Boolean(permissionMap[moduleKey]?.[`can_${action}`]),
  };
}
