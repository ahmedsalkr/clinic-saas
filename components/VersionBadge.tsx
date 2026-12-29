import { APP_VERSION, BUILD_NUMBER } from "@/lib/version";

export default function VersionBadge() {
  return (
    <span className="pointer-events-none fixed bottom-3 end-3 z-50 rounded-md bg-gray-800/70 px-2 py-1 text-xs text-white print:hidden">
      {APP_VERSION} (build {BUILD_NUMBER})
    </span>
  );
}
