"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { CandidateOption } from "./candidate-options";

const VISIBLE = 3;

export function CandidateList({ options }: { options: CandidateOption[] }) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? options : options.slice(0, VISIBLE);
  const hidden = options.length - shown.length;
  return (
    <div role="group" aria-label="Candidates" className="space-y-1 text-sm text-slate-700 dark:text-slate-300">
      <p>May belong to:</p>
      <ul className="space-y-0.5 pl-4">
        {shown.map((option) => (
          <li key={option.variantId} className="list-disc">
            {option.label}
          </li>
        ))}
      </ul>
      {hidden > 0 && (
        <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => setExpanded(true)}>
          +{hidden} more
        </Button>
      )}
    </div>
  );
}
