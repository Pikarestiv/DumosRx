"use client";

import { Button } from "@/components/ui/button";
import { MAIL_PLACEHOLDERS } from "@/lib/admin/mail-placeholders";

interface MailPlaceholderBarProps {
  onInsert: (token: string) => void;
  unknownTokens: string[];
}

export function MailPlaceholderBar({ onInsert, unknownTokens }: MailPlaceholderBarProps) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground">Insert placeholder:</span>
        {MAIL_PLACEHOLDERS.map(({ token, label }) => (
          <Button
            key={token}
            type="button"
            variant="outline"
            size="sm"
            className="h-7 text-xs"
            aria-label={`Insert ${label}`}
            onClick={() => onInsert(token)}
          >
            {token}
          </Button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        Filled in for each recipient, in the subject too. No name becomes &quot;there&quot;, no store becomes
        &quot;your store&quot;. Previews and tests use Ada Obi of Sample Store.
      </p>
      {unknownTokens.length > 0 && (
        <p role="alert" className="text-xs font-medium text-amber-600 dark:text-amber-400">
          Not a known placeholder, will be sent as typed: {unknownTokens.join(", ")}
        </p>
      )}
    </div>
  );
}
