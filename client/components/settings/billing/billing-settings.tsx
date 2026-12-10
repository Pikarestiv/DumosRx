"use client";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ContactSpecialistCard } from "@/components/settings/store/contact-specialist-card";
import { SubscriptionPlans } from "./subscription-plans";
import { BillingHistory } from "./billing-history";
import { ReferralTab } from "./referral-tab";

export function BillingSettings() {
  return (
    <Tabs variant="underline" defaultValue="subscription" className="gap-6">
      <TabsList>
        <TabsTrigger value="subscription">Plan</TabsTrigger>
        <TabsTrigger value="history">Billing history</TabsTrigger>
        <TabsTrigger value="referrals">Referrals</TabsTrigger>
      </TabsList>
      <TabsContent value="subscription" className="space-y-6">
        <SubscriptionPlans />
        <ContactSpecialistCard />
      </TabsContent>
      <TabsContent value="history">
        <BillingHistory />
      </TabsContent>
      <TabsContent value="referrals">
        <ReferralTab />
      </TabsContent>
    </Tabs>
  );
}
