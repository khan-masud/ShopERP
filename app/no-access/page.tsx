import { getT, titled } from "@/lib/server/language";
import { SignOutButton } from "@/components/layout/SignOutButton";
import { requireUserForPage } from "@/lib/server/require-user";

export const generateMetadata = titled("No access");

export default async function NoAccessPage() {
  const t = await getT();
  const user = await requireUserForPage();

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
      <div className="max-w-sm space-y-4 text-center">
        <h1 className="text-lg font-semibold text-slate-900">{t("Your account cannot open any page yet")}</h1>
        <p className="text-sm text-slate-600">
          {t("You are signed in as {email}. Ask an admin to turn on the pages you need.", { email: user.email })}
        </p>
        <SignOutButton />
      </div>
    </main>
  );
}
