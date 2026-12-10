"use client";

import { useRef, useEffect, useMemo, useState } from "react";
import { Tabs } from "@/components/ui/tabs";
import { CloudLinkDialog } from "@/components/settings/cloud-link-dialog";
import { SettingsMobileMenu } from "@/components/settings/settings-mobile-menu";
import { SettingsBranchSwitcher } from "@/components/settings/settings-branch-switcher";
import { settingsTabGroup, settingsTabLabel } from "@/components/settings/settings-nav-items";
import { ScopeChip } from "@/components/settings/shared/settings-controls";
import { SettingsTabNav } from "./settings-tab-nav";
import { SettingsHeader } from "./settings-header";
import { SettingsPanels } from "./settings-panels";
import { DiscardChangesDialog } from "@/components/settings/store/discard-changes-dialog";
import { discardAllUnsavedEdits, hasUnsavedEdits } from "@/lib/hooks/use-unsaved-edit";
import { useSettings } from "@/hooks/use-settings";
import { useRouter } from "next/navigation";

let cachedSettingsNavScrollTop = 0;

function pageChip(tab: string) {
  if (tab === "billing") return <ScopeChip scope="billing" />;
  if (tab === "data-sync") return <ScopeChip scope="this-device" />;
  return undefined;
}

export default function SettingsPage({ isIndex }: { isIndex?: boolean }) {
  const s = useSettings();
  const router = useRouter();
  const asideRef = useRef<HTMLElement>(null);
  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null);
  const branchSwitcher = useMemo(() => <SettingsBranchSwitcher />, []);
  const leaveSafely = (go: () => void) => (hasUnsavedEdits() ? setPendingLeave(() => go) : go());

  useEffect(() => {
    const aside = asideRef.current;
    if (!aside) return;

    if (cachedSettingsNavScrollTop > 0) {
      aside.scrollTop = cachedSettingsNavScrollTop;
    }

    const activeTrigger = aside.querySelector<HTMLElement>('[data-state="active"]');
    if (activeTrigger) {
      activeTrigger.scrollIntoView({ block: "nearest", behavior: "instant" });
    }
  }, [s.activeTab]);

  const handleNavScroll = (e: React.UIEvent<HTMLElement>) => {
    cachedSettingsNavScrollTop = e.currentTarget.scrollTop;
  };

  if (!s.isDesktop && isIndex) {
    return (
      <div
        className="flex flex-col w-full overflow-hidden bg-background"
        style={{ height: "calc(100dvh - var(--tauri-top, env(safe-area-inset-top, 0px)))" }}
      >
        <SettingsHeader title="Settings" onBack={() => router.push("/dashboard")} />
        <div className="flex-1 min-h-0 overflow-y-auto px-4 pb-4">
          <SettingsMobileMenu isAdmin={s.isAdmin} canAccessTab={s.canAccessTab} branchSwitcher={branchSwitcher} />
        </div>
      </div>
    );
  }

  const isBranchPage = settingsTabGroup(s.activeTab) === "branch";

  // With the app sidebar/header hidden on every settings route, this header (and its back button) is the only way out — show…
  // Rationale: docs/CLIENT_COMMENTS.md#line-app-(dashboard)-settings-[tab]-settings-client-tsx-L112
  return (
    <Tabs
      value={s.activeTab}
      onValueChange={(value) => leaveSafely(() => s.handleTabChange(value))}
      orientation="vertical"
      className="flex flex-col md:flex-row w-full overflow-hidden bg-background"
      style={{ height: "calc(100dvh - var(--tauri-top, env(safe-area-inset-top, 0px)))" }}
    >
      <aside
        ref={asideRef}
        onScroll={handleNavScroll}
        className="hidden md:flex md:flex-col w-full md:w-70 flex-shrink-0 h-full min-h-0 overflow-y-auto stable-scrollbar p-3 pr-2"
      >
        <SettingsTabNav isAdmin={s.isAdmin} canAccessTab={s.canAccessTab} branchSwitcher={branchSwitcher} />
      </aside>

      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        <SettingsHeader
          title={settingsTabLabel(s.activeTab)}
          eyebrow={isBranchPage ? s.storeProfile?.name : undefined}
          chip={pageChip(s.activeTab)}
          onBack={() => leaveSafely(() => router.push(s.isDesktop ? "/dashboard" : "/settings"))}
          showBadge
        />

        <div className="flex-1 min-h-0 overflow-y-auto px-4 md:px-6 pb-[calc(6rem+var(--tauri-bottom,env(safe-area-inset-bottom,0px)))] md:pb-24">
          <div className="max-w-5xl">
            <SettingsPanels {...s} />
          </div>
        </div>
      </div>

      <DiscardChangesDialog
        open={pendingLeave !== null}
        onKeepEditing={() => setPendingLeave(null)}
        onDiscard={() => {
          discardAllUnsavedEdits();
          s.resetToSaved();
          pendingLeave?.();
          setPendingLeave(null);
        }}
      />

      <CloudLinkDialog
        open={s.isCloudLinkOpen}
        onOpenChange={s.setIsCloudLinkOpen}
        onSuccess={() => {
          if (s.syncAfterLink) {
            void s.handleSync(true);
          }
        }}
      />
    </Tabs>
  );
}
