"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiClient } from "@/lib/api/client";
import { sync } from "@/lib/db/sync-engine";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Landmark, Loader2 } from "lucide-react";
import { SettingsCard } from "@/components/settings/shared/settings-card";
import { ACCOUNT_MANAGER_ROUTE } from "@/lib/constants/settings-tabs";

const DESCRIPTION = "Customers pay online, and the money goes straight into this account.";

function EmptyAccount({ title, detail }: { title: string; detail: ReactNode }) {
  return (
    <div className="flex items-center gap-4 px-5 py-5 sm:px-6">
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-500 dark:bg-slate-800">
        <Landmark className="h-5 w-5" />
      </div>
      <div className="min-w-0">
        <p className="text-sm font-semibold">{title}</p>
        <div className="text-sm text-muted-foreground">{detail}</div>
      </div>
    </div>
  );
}

// Paystack's six supported countries (see StorePaymentAccountController's OA enum); which of them get a bank list or accou…
// Rationale: docs/CLIENT_COMMENTS.md#block-components-settings-store-online-payments-section-tsx-L29
const SUPPORTED_COUNTRIES = [
  { value: "nigeria", label: "Nigeria" },
  { value: "ghana", label: "Ghana" },
  { value: "kenya", label: "Kenya" },
  { value: "south africa", label: "South Africa" },
  { value: "rwanda", label: "Rwanda" },
  { value: "cote d'ivoire", label: "Côte d'Ivoire" },
];

interface OnlinePaymentsSectionProps {
  storeId: string;
  connectedSubaccountCode?: string | null;
  connectedBankCode?: string | null;
  connectedAccountLast4?: string | null;
}

export function OnlinePaymentsSection({
  storeId,
  connectedSubaccountCode,
  connectedBankCode,
  connectedAccountLast4,
}: OnlinePaymentsSectionProps) {
  const [country, setCountry] = useState("");
  const [bankCode, setBankCode] = useState("");
  const [manualBankName, setManualBankName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [resolvedName, setResolvedName] = useState<string | null>(null);
  const [resolveAttempted, setResolveAttempted] = useState(false);
  const [countryVerifiable, setCountryVerifiable] = useState(true);
  const [confirmedUnverifiable, setConfirmedUnverifiable] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);

  const { data: banksData } = useQuery({
    queryKey: ["payment-banks", storeId, country],
    queryFn: () => apiClient.getPaymentBanks(storeId, country),
    enabled: !!country,
  });
  const banks = banksData?.banks ?? [];
  const effectiveBankCode = banks.length > 0 ? bankCode : manualBankName;

  const resetVerification = () => {
    setResolveAttempted(false);
    setResolvedName(null);
    setCountryVerifiable(true);
    setConfirmedUnverifiable(false);
  };

  const resolveMutation = useMutation({
    mutationFn: () =>
      apiClient.resolvePaymentAccount(storeId, {
        account_number: accountNumber,
        bank_code: effectiveBankCode,
        country,
      }),
    onSuccess: (data) => {
      setResolvedName(data.account_name);
      setCountryVerifiable(data.verifiable);
      setResolveAttempted(true);
    },
    onError: () => {
      toast.error("Could not verify this account. Please double-check the details.");
    },
  });

  const connectMutation = useMutation({
    mutationFn: () =>
      apiClient.createPaymentAccount(storeId, {
        account_number: accountNumber,
        bank_code: effectiveBankCode,
        country,
        confirmed_unverifiable: confirmedUnverifiable,
      }),
    onSuccess: async () => {
      toast.success("Payment account connected.");
      // Server-authoritative paystack_* fields arrive by pull sync only,
      // never written locally from here (see client/AGENTS.md).
      await sync(true);
    },
    onError: (error: unknown) => {
      toast.error(error instanceof Error ? error.message : "Could not connect this bank account.");
    },
  });

  const isUnverifiable = resolveAttempted && !resolvedName && !countryVerifiable;
  const isWrongAccount = resolveAttempted && !resolvedName && countryVerifiable;
  const canConnect =
    resolveAttempted && (resolvedName !== null || (confirmedUnverifiable && !countryVerifiable));
  const canVerify = !!country && !!accountNumber && !!effectiveBankCode && !resolveMutation.isPending;

  if (connectedSubaccountCode) {
    return (
      <SettingsCard title="Online payments" description={DESCRIPTION}>
        <EmptyAccount
          title={`Connected · Bank ${connectedBankCode ?? "-"} · account ending ****${connectedAccountLast4 ?? "----"}`}
          detail={
            <Link href={ACCOUNT_MANAGER_ROUTE} className="font-medium text-primary hover:underline">
              To change it, contact your account manager →
            </Link>
          }
        />
      </SettingsCard>
    );
  }

  if (!isConnecting) {
    return (
      <SettingsCard
        title="Online payments"
        description={DESCRIPTION}
        action={<Button onClick={() => setIsConnecting(true)}>Connect bank account</Button>}
      >
        <EmptyAccount title="No account connected" detail="Connect one so customers can pay when they order." />
      </SettingsCard>
    );
  }

  return (
    <SettingsCard title="Online payments" description={DESCRIPTION} className="border-primary ring-1 ring-primary">
      <div className="space-y-4 px-5 py-5 sm:px-6">
        <div className="space-y-2">
          <Label htmlFor="op-country">Country</Label>
          <Select
            value={country}
            onValueChange={(val) => {
              setCountry(val);
              setBankCode("");
              setManualBankName("");
              resetVerification();
            }}
          >
            <SelectTrigger id="op-country" aria-label="Country" className="w-full">
              <SelectValue placeholder="Select country" />
            </SelectTrigger>
            <SelectContent>
              {SUPPORTED_COUNTRIES.map((c) => (
                <SelectItem key={c.value} value={c.value}>
                  {c.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {!country || banks.length > 0 ? (
          <div className="space-y-2">
            <Label htmlFor="op-bank">Bank</Label>
            <Select
              value={bankCode}
              disabled={!country}
              onValueChange={(val) => {
                setBankCode(val);
                resetVerification();
              }}
            >
              <SelectTrigger id="op-bank" aria-label="Bank" className="w-full">
                <SelectValue placeholder={country ? "Select bank" : "Pick a country first"} />
              </SelectTrigger>
              <SelectContent>
                {banks.map((b) => (
                  <SelectItem key={b.code} value={b.code}>
                    {b.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : (
          <div className="space-y-2">
            <Label htmlFor="op-bank-name">Bank name</Label>
            <Input
              id="op-bank-name"
              value={manualBankName}
              onChange={(e) => {
                setManualBankName(e.target.value);
                resetVerification();
              }}
            />
          </div>
        )}

        <div className="space-y-2">
          <Label htmlFor="op-account-number">Account number</Label>
          <Input
            id="op-account-number"
            value={accountNumber}
            onChange={(e) => {
              setAccountNumber(e.target.value);
              resetVerification();
            }}
          />
        </div>

        <Button
          type="button"
          variant="outline"
          disabled={!canVerify}
          onClick={() => resolveMutation.mutate()}
        >
          {resolveMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Check account
        </Button>

        {resolveAttempted && resolvedName && (
          <p className="text-sm text-emerald-600">Account name: {resolvedName}</p>
        )}

        {isWrongAccount && (
          <p className="text-sm text-destructive">
            We couldn&apos;t find that account. Please check the account number and bank - accounts
            in this country are verified automatically, so these details look wrong.
          </p>
        )}

        {isUnverifiable && (
          <div className="space-y-2">
            <p className="text-sm text-amber-600">
              We can&apos;t verify this automatically - please double-check the details.
            </p>
            <div className="flex items-center gap-2">
              <Checkbox
                id="op-confirm-unverifiable"
                aria-label="I have double-checked these details"
                checked={confirmedUnverifiable}
                onCheckedChange={(checked) => setConfirmedUnverifiable(checked === true)}
              />
              <Label htmlFor="op-confirm-unverifiable" className="text-sm font-normal">
                I have double-checked these details
              </Label>
            </div>
          </div>
        )}
      </div>
      <div className="flex justify-end gap-2 px-5 py-4 sm:px-6">
        <Button type="button" variant="outline" onClick={() => setIsConnecting(false)}>
          Cancel
        </Button>
        <Button
          type="button"
          disabled={!canConnect || connectMutation.isPending}
          onClick={() => connectMutation.mutate()}
        >
          {connectMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Connect account
        </Button>
      </div>
    </SettingsCard>
  );
}
