"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Copy, Check, Users, Gift, UserCheck } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { toast } from "sonner";
import { useReferralTab, type BadgeTone } from "@/lib/hooks/use-referral-tab";
import { formatDateSafe } from "@/lib/utils/date-utils";

const BADGE_TONES = new Map<BadgeTone, string>([
  ["success", "bg-green-500/10 text-green-500 border-green-500/20"],
  ["warning", "bg-yellow-500/10 text-yellow-500 border-yellow-500/20"],
  ["muted", "bg-muted text-muted-foreground border-border"],
]);

export function ReferralTab() {
  const { data: stats, isLoading, isError, referredByLabel, referrals, truncationNote, transactions } = useReferralTab();
  const [copied, setCopied] = useState(false);

  const referralLink = stats?.referral_code ? `${window.location.origin}/register?ref=${stats.referral_code}` : "";

  const copyReferralLink = () => {
    if (!referralLink) return;
    void navigator.clipboard.writeText(referralLink);
    setCopied(true);
    toast.success("Referral link copied to clipboard!");
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="space-y-6">
      {isError && (
        <p className="text-center text-sm text-destructive">
          Failed to load referral data — check your connection.
        </p>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Card className="md:col-span-2 border-none shadow-sm flex flex-col justify-between">
          <CardHeader>
            <CardTitle className="text-xl flex items-center gap-2">
              <Gift className="h-5 w-5 text-primary" /> Invite Others, Earn Credits!
            </CardTitle>
            <CardDescription>
              Share your referral link with other store owners. When they subscribe to any plan,
              you&apos;ll earn a percentage of their payment as credits to offset your own future bills!
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {referredByLabel && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <UserCheck className="h-4 w-4" />
                <span>Referred by</span>
                <span className="font-semibold text-foreground">{referredByLabel}</span>
              </p>
            )}
            <div className="flex items-center gap-2">
              <Input readOnly value={referralLink} placeholder="Loading your referral link..." className="bg-muted/30 border-muted text-sm font-mono truncate" />
              <Button onClick={copyReferralLink} size="field-icon" variant="outline" disabled={!referralLink}>
                {copied ? <Check className="h-4 w-4 text-green-500" /> : <Copy className="h-4 w-4" />}
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card className="border-none shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">Referral Balance</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {isLoading ? (
              <Skeleton className="h-9 w-28" />
            ) : (
              <div className="text-3xl font-black tracking-tight text-primary">₦{(stats?.referral_credits ?? 0).toLocaleString()}</div>
            )}
            <p className="text-xs text-muted-foreground">Automatically applied at checkout to discount your subscriptions.</p>
          </CardContent>
        </Card>
      </div>

      <Card className="border-none shadow-sm">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Users className="h-5 w-5 text-muted-foreground" /> Referred Signups
          </CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : !referrals.length ? (
            <div className="text-center py-8 text-muted-foreground">You haven&apos;t referred anyone yet. Share your link to get started!</div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Store Name</TableHead>
                  <TableHead>Owner</TableHead>
                  <TableHead>Registered On</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Reward Earned</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {referrals.map((ref) => (
                  <TableRow key={ref.id}>
                    <TableCell className="font-semibold">{ref.store_name}</TableCell>
                    <TableCell>{ref.name}</TableCell>
                    <TableCell className="text-muted-foreground text-sm">{formatDateSafe(ref.created_at, "dd/MM/yyyy")}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className={BADGE_TONES.get(ref.badge.tone)}>
                        {ref.badge.label}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right font-semibold">{ref.rewardLabel ?? "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {truncationNote && <p className="pt-3 text-xs text-muted-foreground">{truncationNote}</p>}
        </CardContent>
      </Card>

      <Card className="border-none shadow-sm">
        <CardHeader>
          <CardTitle>Credit Statements</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : !transactions.length ? (
            <EmptyState icon={Gift} title="No credit transactions recorded yet" className="py-8" />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Description</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {transactions.map((txn) => (
                  <TableRow key={txn.id}>
                    <TableCell className="text-muted-foreground text-sm font-mono">{formatDateSafe(txn.created_at, "dd/MM/yyyy HH:mm")}</TableCell>
                    <TableCell>
                      <Badge className={txn.type === "earned" ? "bg-green-500" : "bg-muted-foreground/30 text-foreground"}>
                        {txn.typeLabel}
                      </Badge>
                    </TableCell>
                    <TableCell className={`font-bold ${txn.isCredit ? "text-green-500" : "text-rose-500"}`}>
                      {txn.amountLabel}
                    </TableCell>
                    <TableCell className="text-sm">
                      <div>{txn.description}</div>
                      {txn.fromLabel && <div className="text-xs text-muted-foreground">{txn.fromLabel}</div>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
