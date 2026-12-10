"use client";

import { useRouter } from "next/navigation";
import { MetricCard } from "@/components/ui/metric-card";
import { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { HorizontalScrollFade } from "@/components/ui/scroll-fade";

export interface StatCard {
  title: string;
  value: string;
  comparison?: ReactNode;
  icon: LucideIcon;
  colorScheme?: "blue" | "green" | "red" | "amber" | "default";
  /** Where the figure is itemised. Omitted for a card that stands for no
   * single screen, which then renders exactly as it did before. */
  href?: string;
}

interface DashboardStatsProps {
  statsCards: StatCard[];
}
export function DashboardStats({ statsCards }: DashboardStatsProps) {
  const router = useRouter();

  const getColorStyles = (color?: string) => {
    switch (color) {
      case "blue":
        return {
          wrapper: "border-blue-500/20 bg-blue-500/5",
          icon: "text-blue-500",
          trend: "text-blue-600 dark:text-blue-400",
          border: "border-blue-200/50 hover:border-blue-500/50",
          valueClassName: "font-serif",
        };
      case "green":
        return {
          wrapper: "border-emerald-500/20 bg-emerald-500/5",
          icon: "text-emerald-500",
          trend: "text-emerald-600 dark:text-emerald-400",
          border: "border-emerald-200/50 hover:border-emerald-500/50",
          valueClassName: "font-serif",
        };
      case "red":
        return {
          wrapper: "border-destructive/20 bg-destructive/5",
          icon: "text-destructive",
          trend: "text-destructive",
          border: "border-destructive-200/50 hover:border-destructive-500/50",
          valueClassName: "font-serif",
        };
      case "amber":
        return {
          wrapper: "border-amber-500/20 bg-amber-500/5",
          icon: "text-amber-500",
          trend: "text-amber-600 dark:text-amber-400",
          border: "border-amber-200/50 hover:border-amber-500/50",
          valueClassName: "font-amber font-serif",
        };
      case undefined:
      default:
        return {
          wrapper: "border-border",
          icon: "text-primary",
          trend: "text-primary",
          border: "border-border-200/50 hover:border-border-500/50",
          valueClassName: "font-serif",
        };
    }
  };

  return (
    <div className="-mx-4 sm:mx-0 px-4 sm:px-0">
      <HorizontalScrollFade className="flex overflow-x-auto sm:grid sm:grid-cols-2 lg:grid-cols-4 gap-[10px] sm:gap-4 pb-4 sm:pb-0 touch-hide-scrollbar snap-x snap-mandatory">
        {statsCards.map((stat) => {
          const colors = getColorStyles(stat.colorScheme);
          return (
            <MetricCard
              key={stat.title}
              className={`min-w-[180px] sm:min-w-0 snap-center shrink-0 ${colors.border}`}
              title={stat.title}
              value={stat.value}
              valueClassName={colors.valueClassName}
              icon={<stat.icon className={`h-4 w-4 ${colors.icon}`} />}
              iconBgClass={colors.wrapper}
              description={stat.comparison}
              onClick={stat.href ? () => router.push(stat.href as string) : undefined}
            />
          );
        })}
      </HorizontalScrollFade>
    </div>
  );
}
