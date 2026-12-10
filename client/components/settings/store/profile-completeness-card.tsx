import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { describeMissingProfileItems } from "@/lib/business-profile-completeness";
import type { BusinessInfoEditor } from "@/hooks/use-business-info-editor";
import { cn } from "@/lib/utils";
import { SETTINGS_CARD_SURFACE } from "@/components/settings/shared/settings-card";

export function ProfileCompletenessCard({
  completeness,
  onComplete,
}: {
  completeness: BusinessInfoEditor["completeness"];
  onComplete: (fieldId: string) => void;
}) {
  const { completed, total, percentage, missing } = completeness;
  if (missing.length === 0) return null;

  return (
    <section
      aria-label="Profile completeness"
      className={cn(SETTINGS_CARD_SURFACE, "flex flex-wrap items-center gap-x-6 gap-y-4 px-5 py-4 sm:px-6")}
    >
      <div className="flex min-w-0 flex-1 basis-80 flex-col gap-2">
        <div className="flex justify-between gap-3 text-sm">
          <span className="font-semibold">
            Your business profile is {completed} of {total} complete
          </span>
          <span className="text-muted-foreground">{percentage}%</span>
        </div>
        <Progress value={percentage} className="h-1.5" aria-label="Profile completeness" />
        <p className="text-sm leading-relaxed text-muted-foreground">
          {describeMissingProfileItems(missing)}
        </p>
      </div>
      <Button onClick={() => onComplete(missing[0].fieldId)} className="cursor-pointer">
        Complete profile
      </Button>
    </section>
  );
}
