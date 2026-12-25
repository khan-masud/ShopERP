"use client";

import { LogOut } from "lucide-react";
import { useState } from "react";
import toast from "react-hot-toast";
import { useT } from "@/components/providers/LanguageProvider";
import { readOfflineState } from "@/lib/offline/sales";
import { removeSavedPages } from "@/lib/offline/service-worker";
import { openWithReload } from "@/lib/full-reload";
import { Button } from "@/components/ui/Button";

export function SignOutButton() {
  const t = useT();
  const [isSigningOut, setIsSigningOut] = useState(false);

  async function signOut() {
    if (
      readOfflineState().sales.length > 0 &&
      !window.confirm(
        t("Some sales on this device are not saved on the server yet. They stay here and are sent when you sign in again on this device. Sign out?"),
      )
    ) {
      return;
    }

    setIsSigningOut(true);

    try {
      const res = await fetch("/api/auth/logout", { method: "POST" });
      if (!res.ok) throw new Error("Logout failed. Please try again.");

      // The next person at this computer must not see this person's cart or data.
      window.sessionStorage.clear();
      await removeSavedPages().catch(() => undefined);
      openWithReload("/login");
    } catch {
      toast.error(t("Logout failed. Please try again."));
      setIsSigningOut(false);
    }
  }

  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={signOut}
      isLoading={isSigningOut}
      aria-label={t("Sign out")}
      className="text-slate-600 hover:bg-rose-50 hover:text-rose-700"
    >
      <LogOut size={14} />
      <span className="hidden md:inline">{t("Sign Out")}</span>
    </Button>
  );
}
