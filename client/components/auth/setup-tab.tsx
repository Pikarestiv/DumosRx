"use client";

import { AnimatePresence } from "framer-motion";
import { StoreSwitchConfirmDialog } from "@/components/auth/store-switch-confirm-dialog";
import { WelcomeStep } from "@/components/setup/steps/welcome-step";
import { RegisterStep } from "@/components/setup/steps/register-step";
import { CloudStep } from "@/components/setup/steps/cloud-step";
import { BackupStep } from "@/components/setup/steps/backup-step";
import { SyncingStep } from "@/components/setup/steps/syncing-step";
import { SelectStoreStep } from "@/components/setup/steps/select-store-step";
import type { Onboarding } from "@/app/setup/use-onboarding";

export interface SetupTabProps {
  authHeader: React.ReactNode;
  onboarding: Onboarding;
}

// Every setup step renders through AuthCardShell now, so the header is always injected inside the step's own Card (see eac…
// Rationale: docs/CLIENT_COMMENTS.md#line-components-auth-setup-tab-tsx-L18
export function SetupTab({ authHeader, onboarding }: SetupTabProps) {
  return (
    <>
      <AnimatePresence mode="wait">
        {onboarding.onboardingStep === "welcome" && (
          <WelcomeStep
            onSetStep={onboarding.setStep}
            onGoToRegister={onboarding.goToRegister}
            header={authHeader}
          />
        )}

        {onboarding.onboardingStep === "register" && (
          <RegisterStep
            onRegister={onboarding.handleRegister}
            isLoading={onboarding.isLoading}
            isCloudLinked={onboarding.isCloudLinked}
            existingStores={onboarding.existingStores}
            header={authHeader}
          />
        )}

        {onboarding.onboardingStep === "cloud" && (
          <CloudStep
            onCloudRestore={onboarding.handleCloudRestore}
            isLoading={onboarding.isLoading}
            onGoToRegister={onboarding.goToRegister}
            onGoToBackup={() => onboarding.setStep("backup")}
            header={authHeader}
          />
        )}

        {onboarding.onboardingStep === "backup" && (
          <BackupStep
            onCancel={() => onboarding.setStep("welcome")}
            onRestore={onboarding.handleLocalRestore}
            onGoToCloud={() => onboarding.setStep("cloud")}
            isLoading={onboarding.isLoading}
            header={authHeader}
          />
        )}

        {onboarding.onboardingStep === "syncing" && (
          <SyncingStep
            progress={onboarding.syncProgress}
            status={onboarding.syncStatus}
            header={authHeader}
          />
        )}

        {onboarding.onboardingStep === "select-store" && (
          <SelectStoreStep
            stores={onboarding.cloudStores}
            selectedStoreId={onboarding.selectedStoreId}
            setSelectedStoreId={onboarding.setSelectedStoreId}
            onConfirm={() => void onboarding.handleSelectStoreConfirm()}
            onCancel={() => onboarding.setStep("cloud")}
            isLoading={onboarding.isLoading}
            header={authHeader}
          />
        )}
      </AnimatePresence>

      <StoreSwitchConfirmDialog
        open={onboarding.showConfirmSwitch}
        currentStoreName={onboarding.pendingStoreName}
        targetStoreName={onboarding.pendingTargetStoreName}
        isNewRegistration={onboarding.isPendingNewRegistration}
        onConfirm={onboarding.confirmCloudRestoreSwitch}
        onCancel={onboarding.cancelCloudRestoreSwitch}
      />
    </>
  );
}
