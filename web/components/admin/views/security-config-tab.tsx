"use client";

import { useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Save, RefreshCw, Loader2, ShieldCheck, MailWarning, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { useSystemConfig, useUpdateSystemConfigMutation } from "@/lib/api/hooks";
import { ConfigLoadError } from "./config-load-error";

function isConfigEnabled(value: unknown, defaultValue: boolean): boolean {
  if (value === undefined || value === null) return defaultValue;
  return !(value === false || value === "false" || value === 0 || value === "0");
}

export function SecurityConfigTab() {
  const {
    data: verificationConfig,
    isLoading: verificationLoading,
    isError: verificationIsError,
    error: verificationError,
    refetch: refetchVerification,
  } = useSystemConfig("require_email_verification");
  const {
    data: registrationConfig,
    isLoading: registrationLoading,
    isError: registrationIsError,
    error: registrationError,
    refetch: refetchRegistration,
  } = useSystemConfig("public_registration_enabled");
  const updateMutation = useUpdateSystemConfigMutation();

  const [requireVerification, setRequireVerification] = useState(false);
  const [prevVerificationConfig, setPrevVerificationConfig] = useState(verificationConfig);
  const [allowPublicRegistration, setAllowPublicRegistration] = useState(true);
  const [prevRegistrationConfig, setPrevRegistrationConfig] = useState(registrationConfig);

  if (verificationConfig !== prevVerificationConfig) {
    setPrevVerificationConfig(verificationConfig);
    if (verificationConfig !== undefined && verificationConfig !== null) {
      setRequireVerification(isConfigEnabled(verificationConfig, false));
    }
  }

  if (registrationConfig !== prevRegistrationConfig) {
    setPrevRegistrationConfig(registrationConfig);
    if (registrationConfig !== undefined && registrationConfig !== null) {
      setAllowPublicRegistration(isConfigEnabled(registrationConfig, true));
    }
  }

  const handleSave = async () => {
    try {
      await Promise.all([
        updateMutation.mutateAsync({ key: "require_email_verification", value: requireVerification }),
        updateMutation.mutateAsync({ key: "public_registration_enabled", value: allowPublicRegistration }),
      ]);
      toast.success("Security configuration saved successfully!");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to save configuration");
    }
  };

  if (verificationLoading || registrationLoading) {
    return (
      <div className="flex items-center justify-center p-12">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (verificationIsError || registrationIsError) {
    return (
      <ConfigLoadError
        label="security configuration"
        error={verificationError ?? registrationError}
        onRetry={() => {
          void refetchVerification();
          void refetchRegistration();
        }}
      />
    );
  }

  return (
    <div className="space-y-6">
      <Card className="bg-white dark:bg-slate-900 border-accent/20">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-indigo-500" />
            Security & Authentication
          </CardTitle>
          <CardDescription>
            Manage global security policies and authentication requirements.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="flex flex-row items-center justify-between gap-4 rounded-lg border p-4">
            <div className="space-y-0.5">
              <Label htmlFor="require-email-verification" className="text-base flex items-center gap-2">
                <MailWarning className="h-4 w-4 text-amber-500" />
                Require Email Verification
              </Label>
              <div className="text-sm text-muted-foreground">
                When enabled, newly registered users must verify their email address before they can sync the local POS app or perform sensitive actions on the dashboard.
              </div>
            </div>
            <Switch
              id="require-email-verification"
              checked={requireVerification}
              onCheckedChange={setRequireVerification}
            />
          </div>

          <div className="flex flex-row items-center justify-between gap-4 rounded-lg border p-4">
            <div className="space-y-0.5">
              <Label htmlFor="allow-public-registration" className="text-base flex items-center gap-2">
                <UserPlus className="h-4 w-4 text-emerald-600" />
                Allow Public Self-Registration
              </Label>
              <div className="text-sm text-muted-foreground">
                When disabled, self-serve account creation is paused and visitors are shown a Contact Us notice. Admin-created stores and onboarding links continue to work.
              </div>
            </div>
            <Switch
              id="allow-public-registration"
              checked={allowPublicRegistration}
              onCheckedChange={setAllowPublicRegistration}
            />
          </div>
        </CardContent>
        <CardFooter className="bg-slate-50 dark:bg-slate-800/50 p-4 border-t flex justify-end">
          <Button onClick={() => void handleSave()} disabled={updateMutation.isPending} className="bg-indigo-600 hover:bg-indigo-700">
            {updateMutation.isPending ? <RefreshCw className="w-4 h-4 mr-2 animate-spin" /> : <Save className="w-4 h-4 mr-2" />}
            Save Configuration
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
