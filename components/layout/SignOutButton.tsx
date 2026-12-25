"use client";

import { LogOut } from "lucide-react";
import { useState } from "react";
import toast from "react-hot-toast";
import { openWithReload } from "@/lib/full-reload";
import { Button } from "@/components/ui/Button";

export function SignOutButton() {
  const [isSigningOut, setIsSigningOut] = useState(false);

  async function signOut() {
    setIsSigningOut(true);

    try {
      const res = await fetch("/api/auth/logout", { method: "POST" });
      if (!res.ok) throw new Error("Logout failed");

      // The next person at this computer must not see this person's cart or data.
      window.sessionStorage.clear();
      openWithReload("/login");
    } catch {
      toast.error("Logout failed. Please try again.");
      setIsSigningOut(false);
    }
  }

  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={signOut}
      isLoading={isSigningOut}
      aria-label="Sign out"
      className="text-slate-600 hover:bg-rose-50 hover:text-rose-700"
    >
      <LogOut size={14} />
      <span className="hidden md:inline">Sign Out</span>
    </Button>
  );
}
