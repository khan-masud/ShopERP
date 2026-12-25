import { cookies } from "next/headers";
import { titled } from "@/lib/server/language";
import { ACCESS_COOKIE_NAME, REFRESH_COOKIE_NAME } from "@/lib/server/constants";
import { getSiteBranding } from "@/lib/server/site-settings";
import { LoginForm } from "./LoginForm";

export const generateMetadata = titled("Sign in");

export default async function LoginPage() {
  const { site_name: siteName, tagline } = await getSiteBranding();
  const store = await cookies();
  const mayBeSignedIn = store.has(ACCESS_COOKIE_NAME) || store.has(REFRESH_COOKIE_NAME);

  return <LoginForm siteName={siteName} tagline={tagline} mayBeSignedIn={mayBeSignedIn} />;
}
