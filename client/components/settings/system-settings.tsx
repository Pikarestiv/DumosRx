"use client";

import { useMemo } from "react";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { APP_NAME, APP_VERSION, BUILD_SHA, SUPPORT_EMAIL } from "@/lib/constants";
import { isTauri } from "@/lib/db/core";
import { IosInstallCard } from "./ios-install-card";
import { AndroidInstallCard } from "./android-install-card";
import { DownloadAppsCard } from "./download-apps-card";
import { getDeviceId } from "@/lib/utils/device-id";
import { getDeviceLabel } from "@/lib/utils/device-label";

export function reportedOs(userAgent: string) {
  if (/Android/.test(userAgent)) return "Android";
  if (/iPhone|iPad|iPod/.test(userAgent)) return "iOS";
  if (userAgent.includes("Mac")) return "macOS";
  if (userAgent.includes("Win")) return "Windows";
  return "Linux";
}

export function SystemSettings() {
  const isHydrated = useHydrated();
  const device = useMemo(
    () => (isHydrated ? { id: getDeviceId(), label: getDeviceLabel() } : null),
    [isHydrated],
  );

  return (
    <div className="space-y-6">
      <IosInstallCard />
      <AndroidInstallCard />
      {!isTauri() && <DownloadAppsCard />}

      <Card>
        <CardHeader>
          <CardTitle>This device</CardTitle>
          <CardDescription>
            Version and device details, useful when you contact support.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between">
            <Label className="text-muted-foreground font-normal">
              App version
            </Label>
            <p className="text-sm font-medium">{APP_VERSION}</p>
          </div>

          <Separator />

          <div className="flex items-center justify-between">
            <Label className="text-muted-foreground font-normal">Build</Label>
            <p className="text-sm font-mono font-medium select-all">{BUILD_SHA}</p>
          </div>

          <Separator />

          <div className="flex items-center justify-between gap-4">
            <Label className="text-muted-foreground font-normal">Device name</Label>
            <div className="text-right">
              <p className="text-sm font-medium">
                {device?.label ?? "Unnamed device"}
              </p>
              <p className="text-xs font-mono text-muted-foreground select-all">
                {device?.id ?? "-"}
              </p>
            </div>
          </div>

          <Separator />

          <div className="flex items-center justify-between">
            <Label className="text-muted-foreground font-normal">
              Running as
            </Label>
            <p className="text-sm font-medium">
              {isTauri() ? "Desktop app" : "Web browser"}
            </p>
          </div>

          <Separator />

          <div className="flex items-center justify-between">
            <Label className="text-muted-foreground font-normal">
              Operating system (reported)
            </Label>
            <p className="text-sm font-medium">
              {typeof window !== "undefined" ? reportedOs(navigator.userAgent) : "Unknown"}
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>About {APP_NAME}</CardTitle>
          <CardDescription>Software information and licensing</CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          <p>
            DumosRx is a professional retail and store management system
            designed to streamline operations, track inventory, and manage sales
            with ease.
          </p>
          <p className="mt-4">
            Need help? Reach us at{" "}
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="text-primary hover:underline"
            >
              {SUPPORT_EMAIL}
            </a>
          </p>
          <p className="mt-4">
            © 2019 - {new Date().getFullYear()} {APP_NAME}. All rights reserved.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
