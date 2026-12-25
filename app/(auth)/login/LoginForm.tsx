"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import toast from "react-hot-toast";
import { z } from "zod";
import { Lock, Mail, ShieldCheck, Store } from "lucide-react";
import { useT } from "@/components/providers/LanguageProvider";
import { Button } from "@/components/ui/Button";
import { AppVersion } from "@/components/common/AppVersion";
import { safeNextPath } from "@/lib/safe-next-path";

const lowStockDismissKey = "shoperp.warning.dismiss.low";
const outOfStockDismissKey = "shoperp.warning.dismiss.out";

const loginSchema = z.object({
  email: z.string().email("Enter a valid work email"),
  password: z.string().min(1, "Enter your password"),
});

function nextPath() {
  return safeNextPath(new URLSearchParams(window.location.search).get("next"));
}

type LoginValues = z.infer<typeof loginSchema>;

type LoginFormProps = {
  siteName: string;
  tagline: string;
  /** There are session cookies, which can still be valid. */
  mayBeSignedIn: boolean;
};

export function LoginForm({ siteName, tagline, mayBeSignedIn }: LoginFormProps) {
  const t = useT();
  const router = useRouter();
  const [isCheckingSession, setIsCheckingSession] = useState(mayBeSignedIn);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: "",
      password: "",
    },
  });

  useEffect(() => {
    if (!mayBeSignedIn) return;

    async function verifySession() {
      try {
        const res = await fetch("/api/auth/me", {
          cache: "no-store",
        });

        if (res.ok) {
          router.replace(nextPath());
          return;
        }
      } catch {
        // Keep on login page when auth check fails.
      } finally {
        setIsCheckingSession(false);
      }
    }

    void verifySession();
  }, [mayBeSignedIn, router]);

  async function onSubmit(values: LoginValues) {
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(values),
    });

    const payload = (await res.json().catch(() => null)) as
      | { success: boolean; message?: string }
      | null;

    if (!res.ok || !payload?.success) {
      toast.error(payload?.message ? t(payload.message) : t("Invalid credentials. Please verify and try again."));
      return;
    }

    try {
      window.sessionStorage.removeItem(lowStockDismissKey);
      window.sessionStorage.removeItem(outOfStockDismissKey);
    } catch {
      // Ignore storage cleanup failures.
    }

    toast.success(t("Authentication successful"));

    router.replace(nextPath());
    router.refresh();
  }

  if (isCheckingSession) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950">
        <div className="flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/80 px-6 py-3.5 text-xs font-medium text-slate-300 shadow-xl backdrop-blur-md">
          <div className="h-4 w-4 animate-spin rounded-full border-2 border-slate-600 border-t-white" />
          {t("Checking your session...")}
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-slate-950 p-4 sm:p-6">
      {/* Subtle Background Pattern */}
      <div className="pointer-events-none absolute inset-0 erp-grid-bg opacity-30" />
      <div className="pointer-events-none absolute -top-40 left-1/2 h-96 w-[700px] -translate-x-1/2 rounded-full bg-blue-600/10 blur-[130px]" />

      {/* Main Login Card */}
      <div className="relative z-10 w-full max-w-sm rounded-2xl border border-slate-800 bg-slate-900/90 p-8 shadow-2xl backdrop-blur-xl sm:p-9">
        <div className="mb-7 flex flex-col items-center text-center">
          <div className="mb-4 inline-flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-b from-slate-800 to-slate-900 text-white shadow-inner border border-slate-700/80">
            <Store size={22} className="text-blue-400" />
          </div>

          <h1 className="text-xl font-bold tracking-tight text-white">{siteName}</h1>
          <p className="mt-1 text-xs text-slate-400">{tagline}</p>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div>
            <label htmlFor="login-email" className="mb-1.5 block text-xs font-medium text-slate-300">{t("Work Email")}</label>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-2.5 text-slate-500">
                <Mail size={15} />
              </span>
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                className="h-10 w-full rounded-lg border border-slate-700 bg-slate-800/80 pl-9 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                {...register("email")}
              />
            </div>
            {errors.email?.message ? (
              <p className="mt-1 text-[11px] font-medium text-rose-400">{t(errors.email.message)}</p>
            ) : null}
          </div>

          <div>
            <label htmlFor="login-password" className="mb-1.5 block text-xs font-medium text-slate-300">{t("Password")}</label>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-2.5 text-slate-500">
                <Lock size={15} />
              </span>
              <input
                id="login-password"
                type="password"
                autoComplete="current-password"
                placeholder="••••••••"
                className="h-10 w-full rounded-lg border border-slate-700 bg-slate-800/80 pl-9 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                {...register("password")}
              />
            </div>
            {errors.password?.message ? (
              <p className="mt-1 text-[11px] font-medium text-rose-400">{t(errors.password.message)}</p>
            ) : null}
          </div>

          <div className="pt-1">
            <Button
              type="submit"
              variant="primary"
              size="lg"
              className="w-full bg-blue-600 font-semibold text-white hover:bg-blue-500 shadow-md"
              disabled={isSubmitting}
              isLoading={isSubmitting}
            >
              {t("Login")}
            </Button>
          </div>
        </form>

        <div className="mt-6 flex items-center justify-center gap-1.5 border-t border-slate-800/80 pt-4 text-[11px] text-slate-400">
          <ShieldCheck size={13} className="text-emerald-400" />
          <span>{t("Encrypted Session")}</span>
        </div>
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-4 z-10 px-4 text-center text-xs text-slate-500">
        ShopERP <AppVersion /> {t("• Developed by")}{" "}
        <a
          href="https://facebook.com/abdullahalmasud.khan.1"
          target="_blank"
          rel="noreferrer"
          className="pointer-events-auto font-medium text-slate-400 hover:text-slate-300 hover:underline"
        >
          Abdullah Al Masud
        </a>
      </div>
    </div>
  );
}

