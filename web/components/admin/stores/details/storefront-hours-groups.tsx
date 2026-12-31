"use client";

import { useState } from "react";

import { DEFAULT_DAY_HOURS, StorefrontHoursEditor } from "./storefront-hours-editor";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { groupHours, type HoursGroup } from "@/lib/admin/storefront-draft";
import type { DayHours, OpeningHours } from "@/lib/storefront-hours";

interface StorefrontHoursGroupsProps {
  hours: OpeningHours;
  onChange: (hours: OpeningHours) => void;
  disabled: boolean;
}

export function StorefrontHoursGroups({ hours, onChange, disabled }: StorefrontHoursGroupsProps) {
  const [groups] = useState<HoursGroup[]>(() => groupHours(hours));
  const [eachDay, setEachDay] = useState(false);

  const setGroup = ({ days }: HoursGroup, value: DayHours | null) =>
    onChange({ ...hours, ...Object.fromEntries(days.map((day) => [day, value])) });

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium text-slate-900 dark:text-slate-100">Opening hours</p>
        {eachDay || disabled ? null : (
          <button
            type="button"
            onClick={() => setEachDay(true)}
            className="min-h-11 text-sm font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
          >
            Set each day
          </button>
        )}
      </div>
      {eachDay ? (
        <StorefrontHoursEditor hours={hours} onChange={onChange} disabled={disabled} />
      ) : (
        <div className="divide-y divide-slate-100 border-t border-slate-100 dark:divide-slate-800 dark:border-slate-800">
          {groups.map((group) => {
            const day = hours[group.days[0]];
            const invalid = Boolean(day && day.open >= day.close);
            return (
              <div key={group.label} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                <Switch
                  checked={Boolean(day)}
                  disabled={disabled}
                  aria-label={`${group.label} open`}
                  onCheckedChange={(open) => setGroup(group, open ? DEFAULT_DAY_HOURS : null)}
                />
                <span className="min-w-0 flex-1 text-slate-900 dark:text-slate-100">{group.label}</span>
                {day ? (
                  <span className="flex basis-full items-center gap-2 sm:basis-auto">
                    <Input
                      type="time"
                      aria-label={`${group.label} opens at`}
                      aria-invalid={invalid}
                      value={day.open}
                      disabled={disabled}
                      onChange={(event) => setGroup(group, { ...day, open: event.target.value })}
                      className="h-11 w-28"
                    />
                    <span className="text-sm text-slate-500">to</span>
                    <Input
                      type="time"
                      aria-label={`${group.label} closes at`}
                      aria-invalid={invalid}
                      value={day.close}
                      disabled={disabled}
                      onChange={(event) => setGroup(group, { ...day, close: event.target.value })}
                      className="h-11 w-28"
                    />
                  </span>
                ) : (
                  <span className="text-slate-500 dark:text-slate-400">Closed</span>
                )}
                {invalid ? <span className="basis-full text-xs text-destructive">Closing must be after opening</span> : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
