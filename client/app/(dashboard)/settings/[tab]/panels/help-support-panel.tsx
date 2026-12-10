"use client";

import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SettingRow, SettingsCard } from "@/components/settings/shared/settings-card";
import { ContactSpecialistCard } from "@/components/settings/store/contact-specialist-card";
import { useAssistantPanel } from "@/lib/store/use-assistant-panel";
import { GUIDES_URL } from "@/lib/constants";

export function HelpSupportPanel() {
  return (
    <>
      <SettingsCard title="Guides" description="Step-by-step help for everything in DumosRx.">
        <SettingRow title="How-to guides" description="Short guides with pictures, opened in your browser.">
          <Button variant="outline" asChild>
            <a href={GUIDES_URL} target="_blank" rel="noopener noreferrer">
              Open guides
              <ExternalLink className="h-4 w-4" />
            </a>
          </Button>
        </SettingRow>
        <SettingRow title="Ask the assistant" description="Type a question and get an answer straight away.">
          <Button variant="outline" onClick={() => useAssistantPanel.getState().open()}>
            Ask a question
          </Button>
        </SettingRow>
        <SettingRow title="Help centre" description="Videos, contact details and a form to report a problem.">
          <Button variant="outline" asChild>
            <Link href="/help">Open help centre</Link>
          </Button>
        </SettingRow>
      </SettingsCard>
      <ContactSpecialistCard title="Need help? Talk to your account manager" />
    </>
  );
}
