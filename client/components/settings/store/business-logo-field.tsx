import { useRef } from "react";
import { ImageIcon, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useFeatureGate } from "@/lib/hooks/use-feature-gate";

interface BusinessLogoFieldProps {
  logo: string;
  autoFocus: boolean;
  onUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onRemove: () => void;
}

export function BusinessLogoField({ logo, autoFocus, onUpload, onRemove }: BusinessLogoFieldProps) {
  const { canCustomizeTheme, getUpgradeMessage } = useFeatureGate();
  const inputRef = useRef<HTMLInputElement>(null);

  const uploadButton = (
    <Button
      id="business-logo"
      type="button"
      variant="outline"
      disabled={!canCustomizeTheme}
      autoFocus={autoFocus}
      onClick={() => inputRef.current?.click()}
      className="cursor-pointer"
    >
      {!canCustomizeTheme && <Lock className="h-3 w-3" />}
      {logo ? "Change logo" : "Upload logo"}
    </Button>
  );

  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Logo</span>
      <div className="flex items-center gap-4">
        {logo ? (
          <img src={logo} alt="Business logo" className="h-18 w-18 shrink-0 rounded-xl border bg-white object-contain p-1" />
        ) : (
          <div className="flex h-18 w-18 shrink-0 items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 text-muted-foreground dark:border-slate-700 dark:bg-slate-800/50">
            <ImageIcon className="h-5 w-5" />
          </div>
        )}
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex flex-wrap gap-2">
            {canCustomizeTheme ? (
              uploadButton
            ) : (
              <TooltipProvider delayDuration={1000}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="inline-block">{uploadButton}</span>
                  </TooltipTrigger>
                  <TooltipContent>
                    <p>{getUpgradeMessage("custom_branding")}</p>
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            )}
            {logo && (
              <Button type="button" variant="ghost" onClick={onRemove} className="cursor-pointer text-destructive hover:text-destructive">
                Remove
              </Button>
            )}
          </div>
          <span className="text-xs text-muted-foreground">
            SVG, PNG or JPG, up to 1 MB. A square image prints best on receipts. Saves as soon as you pick it.
          </span>
        </div>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        disabled={!canCustomizeTheme}
        onChange={onUpload}
      />
    </div>
  );
}
