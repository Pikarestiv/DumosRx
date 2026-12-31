import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

export function getGreeting(now: Date = new Date()): string {
  const hour = now.getHours();
  if (hour < 12) return "Good morning,";
  if (hour < 17) return "Good afternoon,";
  return "Good evening,";
}

interface HeaderPageHeadingProps {
  pageInfo: { title: string; desc: string } | null;
  firstName?: string;
}

/** Either a time-of-day greeting with the user's name (dashboard home), or
 * the current page's title with a tooltip for its description. */
export function HeaderPageHeading({
  pageInfo,
  firstName,
}: HeaderPageHeadingProps) {
  if (!pageInfo) {
    return (
      <>
        <span className="text-foreground text-xl sm:text-2xl font-bold tracking-tight">
          {getGreeting()}
        </span>
        <span className="text-foreground text-xl sm:text-2xl font-bold tracking-tight truncate">
          {firstName}
        </span>
      </>
    );
  }

  if (!pageInfo.desc) {
    return (
      <span className="text-foreground text-xl sm:text-2xl font-bold tracking-tight">
        {pageInfo.title}
      </span>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <TooltipProvider delayDuration={1000}>
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="text-foreground text-xl sm:text-2xl font-bold tracking-tight cursor-default">
              {pageInfo.title}
            </span>
          </TooltipTrigger>
          <TooltipContent
            side="bottom"
            align="start"
            className="max-w-[300px] text-sm"
          >
            <p>{pageInfo.desc}</p>
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    </div>
  );
}
