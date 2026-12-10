"use client";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BroadcastsTab } from "@/components/admin/views/broadcasts-tab";
import { FeedbackTab } from "@/components/admin/views/feedback-tab";
import { MailsTab } from "@/components/admin/views/mails-tab";
import { EmailTemplatesTab } from "@/components/admin/views/email-templates-tab";
import { MessageSquare, Radio, Mail, MessageCircle, FileText } from "lucide-react";
import { useAdminAuthStore, checkIsSuperAdmin } from "@/lib/store/use-admin-auth-store";

export default function CommunicationsPage() {
  const { user } = useAdminAuthStore();
  const isSuperAdmin = checkIsSuperAdmin(user?.role);

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black tracking-tight flex items-center gap-2">
            <MessageSquare className="h-8 w-8 text-indigo-500" />
            Communications Hub
          </h1>
          <p className="text-muted-foreground mt-1">
            Manage global broadcasts, direct emails, the templates they use, and incoming user feedback.
          </p>
        </div>
      </div>

      <Tabs defaultValue="broadcasts" className="w-full">
        <TabsList className="mb-4 bg-slate-100 dark:bg-slate-900 w-full justify-start overflow-x-auto overflow-y-hidden flex-nowrap touch-hide-scrollbar p-1 h-auto">
          <TabsTrigger value="broadcasts" className="flex items-center gap-2">
            <Radio className="h-4 w-4" />
            In-App Broadcasts
          </TabsTrigger>
          {isSuperAdmin && (
            <TabsTrigger value="mails" className="flex items-center gap-2">
              <Mail className="h-4 w-4" />
              Email Campaigns
            </TabsTrigger>
          )}
          {isSuperAdmin && (
            <TabsTrigger value="templates" className="flex items-center gap-2">
              <FileText className="h-4 w-4" />
              Templates
            </TabsTrigger>
          )}
          {isSuperAdmin && (
            <TabsTrigger value="feedback" className="flex items-center gap-2">
              <MessageCircle className="h-4 w-4" />
              User Feedback
            </TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="broadcasts" className="focus-visible:outline-none focus-visible:ring-0">
          <BroadcastsTab />
        </TabsContent>

        {isSuperAdmin && (
          <TabsContent value="mails" className="focus-visible:outline-none focus-visible:ring-0">
            <MailsTab />
          </TabsContent>
        )}

        {isSuperAdmin && (
          <TabsContent value="templates" className="focus-visible:outline-none focus-visible:ring-0">
            <EmailTemplatesTab />
          </TabsContent>
        )}

        {isSuperAdmin && (
          <TabsContent value="feedback" className="focus-visible:outline-none focus-visible:ring-0">
            <FeedbackTab />
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}
