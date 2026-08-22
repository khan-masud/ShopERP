import { APP_VERSION } from "@/lib/version";

interface AppVersionProps {
  prefix?: string;
  suffix?: string;
  className?: string;
  showPrefixV?: boolean;
}

export function AppVersion({
  prefix = "",
  suffix = "",
  className,
  showPrefixV = true,
}: AppVersionProps) {
  const versionText = showPrefixV ? APP_VERSION : APP_VERSION.replace(/^v/i, "");

  return (
    <span className={className}>
      {prefix}
      {versionText}
      {suffix}
    </span>
  );
}
