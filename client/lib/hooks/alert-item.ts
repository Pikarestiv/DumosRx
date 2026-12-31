import type React from "react";

export interface AlertItem {
  id: string;
  title: string;
  description: string;
  icon: React.ElementType;
  priority: "critical" | "warning" | "info" | "success";
  actionLabel: string;
  actionRoute?: string;
  onAction?: () => void;
}
