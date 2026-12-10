"use client";

import { useState } from "react";
import { Plus, Loader2, CreditCard, Smartphone, Banknote, Landmark } from "lucide-react";
import { useStore } from "@/lib/context/store-context";
import { useAuth } from "@/lib/context/auth-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { SettingRow, SettingsCard } from "@/components/settings/shared/settings-card";
import { RowActions } from "@/components/settings/shared/row-actions";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import {
  usePaymentAccounts,
  useSavePaymentAccountMutation,
  useDeletePaymentAccountMutation,
} from "@/lib/hooks/use-payment-accounts";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { NIGERIAN_BANKS } from "@/lib/constants/suggestions";
import { SearchableInput } from "@/components/ui/searchable-input";
import { useDefaultPaymentAccounts } from "@/lib/hooks/use-default-payment-accounts";
import type { PaymentAccount } from "@/lib/types/payment-account";

interface PaymentAccountsCardProps {
  requirePaymentAccount: boolean;
  setRequirePaymentAccount: (value: boolean) => void;
}

export function PaymentAccountsCard({ requirePaymentAccount, setRequirePaymentAccount }: PaymentAccountsCardProps) {
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [accountToDelete, setAccountToDelete] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [setAsDefault, setSetAsDefault] = useState(false);

  const [formData, setFormData] = useState({
    name: "",
    account_type: "bank",
    account_number: "",
    bank_name: "",
  });

  const { storeProfile, updateStoreProfile } = useStore();
  const { user, isAdmin } = useAuth();
  const { defaults, setDefaultAccount } = useDefaultPaymentAccounts();

  const activeStoreId = storeProfile?.id;
  const activeUserId = user?.id;

  const { accounts, loading } = usePaymentAccounts(activeStoreId);

  const handleOpenDialog = (account?: PaymentAccount) => {
    if (account) {
      setEditingId(account.id);
      setFormData({
        name: account.name,
        account_type: account.account_type,
        account_number: account.account_number || "",
        bank_name: account.bank_name || "",
      });
      const method = account.account_type === "pos_terminal" ? "card" : "transfer";
      setSetAsDefault(defaults[`${activeStoreId}_${method}`] === account.id);
    } else {
      setEditingId(null);
      setSetAsDefault(false);
      setFormData({
        name: "",
        account_type: "bank",
        account_number: "",
        bank_name: "",
      });
    }
    setIsDialogOpen(true);
  };

  const saveMutation = useSavePaymentAccountMutation();

  const handleSave = () => {
    if (!formData.name) {
      toast.error("Account name is required");
      return;
    }
    if (saveMutation.isPending) return;
    saveMutation.mutate(
      { formData, editingId, activeUserId, activeStoreId },
      {
        onSuccess: (accountId) => {
          if (setAsDefault && activeStoreId) {
            setDefaultAccount(activeStoreId, formData.account_type === "pos_terminal" ? "card" : "transfer", accountId);
          }
          setIsDialogOpen(false);
        },
      },
    );
  };

  const deleteMutation = useDeletePaymentAccountMutation(activeStoreId);

  const handleDelete = async () => {
    if (!accountToDelete) return;
    try {
      await deleteMutation.mutateAsync(accountToDelete);
    } finally {
      setIsConfirmOpen(false);
      setAccountToDelete(null);
    }
  };

  const getIcon = (type: string) => {
    switch (type) {
      case "bank": return <Banknote className="h-4 w-4 text-primary" />;
      case "pos_terminal": return <CreditCard className="h-4 w-4 text-purple-500" />;
      case "mobile_money": return <Smartphone className="h-4 w-4 text-green-500" />;
      default: return <Banknote className="h-4 w-4" />;
    }
  };

  const typeLabel = (type: string) =>
    type === "bank" ? "Bank account" : type === "pos_terminal" ? "POS machine" : "Mobile money";
  const hasAccounts = accounts.length > 0;

  return (
    <SettingsCard
      title="Receiving accounts"
      description={
        <>
          The bank accounts and POS machines that card and transfer payments go into.
          {isAdmin && (
            <span className="mt-3 block">
              <Button onClick={() => handleOpenDialog()}>
                <Plus className="h-4 w-4" />
                Add account
              </Button>
            </span>
          )}
        </>
      }
    >
      {loading && (
        <div className="flex justify-center p-8">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      )}
      {!loading && !hasAccounts && (
        <div className="flex items-center gap-4 px-5 py-5 sm:px-6">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-500 dark:bg-slate-800">
            <Landmark className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-semibold">No accounts yet</p>
            <p className="text-sm text-muted-foreground">Add one to track which account each card or transfer payment went into.</p>
          </div>
        </div>
      )}
      {!loading &&
        accounts.map((account) => (
          <div key={account.id} className="flex items-center gap-4 px-5 py-4 sm:px-6">
            <div className="rounded-full bg-muted p-2">{getIcon(account.account_type)}</div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">{account.name}</p>
              <p className="text-sm text-muted-foreground">
                {typeLabel(account.account_type)}
                {account.bank_name && ` · ${account.bank_name}`}
                {account.account_number && ` · ${account.account_number}`}
              </p>
            </div>
            {isAdmin && (
              <RowActions
                name={account.name}
                onEdit={() => handleOpenDialog(account)}
                menu={[
                  {
                    label: "Delete",
                    destructive: true,
                    onSelect: () => {
                      setAccountToDelete(account.id);
                      setIsConfirmOpen(true);
                    },
                  },
                ]}
              />
            )}
          </div>
        ))}
      <SettingRow
        title="Ask which account received the payment"
        titleId="require-payment-account-label"
        muted={!hasAccounts}
        description={
          hasAccounts
            ? "Cashiers pick the account or POS machine for every card and transfer payment."
            : "Add an account first."
        }
      >
        <Switch
          aria-labelledby="require-payment-account-label"
          disabled={!hasAccounts}
          checked={hasAccounts && requirePaymentAccount}
          onCheckedChange={(checked) => {
            setRequirePaymentAccount(checked);
            void updateStoreProfile({ require_payment_account: checked ? 1 : 0 });
          }}
        />
      </SettingRow>

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{!!(editingId) && "Edit account"}
                      {!(editingId) && "Add account"}</DialogTitle>
            <DialogDescription>
              Details for tracking where payments are received.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>Account Name *</Label>
              <Input 
                placeholder="e.g. Moniepoint POS 1, Zenith Main" 
                value={formData.name}
                onChange={(e) => setFormData({...formData, name: e.target.value})}
              />
            </div>
            <div className="space-y-2">
              <Label>Account Type</Label>
              <Select 
                value={formData.account_type} 
                onValueChange={(val) => setFormData({...formData, account_type: val})}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="bank">Bank Account</SelectItem>
                  <SelectItem value="pos_terminal">POS Terminal</SelectItem>
                  <SelectItem value="mobile_money">Mobile Money (OPay, Palmpay)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Bank Name (Optional)</Label>
                <SearchableInput 
                  id="bank_name"
                  placeholder="e.g. Zenith Bank" 
                  value={formData.bank_name}
                  onValueChange={(val) => setFormData({...formData, bank_name: val})}
                  options={NIGERIAN_BANKS}
                />
              </div>
              <div className="space-y-2">
                <Label>Account Number (Optional)</Label>
                <Input 
                  placeholder="e.g. 1012345678" 
                  value={formData.account_number}
                  onChange={(e) => setFormData({...formData, account_number: e.target.value})}
                />
              </div>
            </div>
            
            <div className="flex items-center gap-2 pt-2">
              <input 
                type="checkbox" 
                id="setAsDefaultNew"
                className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary accent-primary cursor-pointer"
                checked={setAsDefault}
                onChange={(e) => setSetAsDefault(e.target.checked)}
              />
              <label htmlFor="setAsDefaultNew" className="text-sm cursor-pointer select-none">
                Set as default for <span className="font-bold">{formData.account_type === "pos_terminal" && "Card"}
                              {!(formData.account_type === "pos_terminal") && "Transfer"}</span> on this device
              </label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsDialogOpen(false)} disabled={saveMutation.isPending}>Cancel</Button>
            <Button onClick={handleSave} disabled={saveMutation.isPending}>
              {saveMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Save Account
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={isConfirmOpen}
        onOpenChange={setIsConfirmOpen}
        title="Delete this account?"
        description="Past sales that used it keep their record."
        confirmLabel="Delete"
        variant="destructive"
        onConfirm={handleDelete}
      />
    </SettingsCard>
  );
}
