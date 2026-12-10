import React from "react";
import { ChevronLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { UserProfileBadge } from "@/components/dashboard/user-profile-badge";

interface SettingsHeaderProps {
  title: string;
  onBack: () => void;
  showBadge?: boolean;
}

// Shared by the mobile menu-list route and every inner tab — with the app sidebar/header hidden on all settings routes, th…
// Rationale: docs/CLIENT_COMMENTS.md#block-app-(dashboard)-settings-[tab]-settings-header-tsx-L12
function SettingsHeaderInner({
  title,
  onBack,
  showBadge,
}: SettingsHeaderProps) {
  return (
    <div className="shrink-0 flex items-center gap-3 px-4 py-4 border-border/50">
      <Button
        variant="outline"
        size="icon"
        aria-label="Back"
        className="h-9 w-9 rounded-xl bg-muted/50 border-border/50 text-muted-foreground hover:text-accent-foreground shrink-0"
        onClick={onBack}
      >
        <ChevronLeft className="h-5 w-5" />
      </Button>

      {/* The page's <h1>: every settings route renders this header, and the
          app sidebar/header are hidden here, so this is the only title. */}
      <h1 className="text-lg font-semibold capitalize">{title}</h1>

      {showBadge && (
        <div className="ml-auto hidden sm:block">
          <UserProfileBadge />
        </div>
      )}
    </div>
  );
}

/** Memoized for the same reason as SettingsTabNav: its props don't depend on
 * the settings form state its parent re-renders for. */
export const SettingsHeader = React.memo(SettingsHeaderInner);
