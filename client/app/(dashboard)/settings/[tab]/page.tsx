import { Suspense } from "react";
import SettingsClient from "./settings-client";
import { ALL_SETTINGS_TABS, SETTINGS_TAB_ALIASES } from "@/lib/constants/settings-tabs";

export function generateStaticParams() {
  return [...ALL_SETTINGS_TABS, ...SETTINGS_TAB_ALIASES.keys()].map((tab) => ({ tab }));
}

export default function SettingsPage() {
  return (
    <Suspense fallback={<div className="p-8 flex items-center justify-center min-h-screen">Loading settings...</div>}>
      <SettingsClient />
    </Suspense>
  );
}
