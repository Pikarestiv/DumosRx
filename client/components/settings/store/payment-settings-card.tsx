import { Switch } from "@/components/ui/switch";
import { useStore } from "@/lib/context/store-context";
import { SettingRow, SettingsCard } from "@/components/settings/shared/settings-card";
import { SavedPill, useSavedFlash } from "@/components/settings/shared/settings-controls";

interface PaymentSettingsCardProps {
  enabledPaymentMethods: string[];
  setEnabledPaymentMethods: (val: string[]) => void;
}

export const PAYMENT_METHODS = [
  { id: "cash", label: "Cash", help: "Notes and coins." },
  { id: "card", label: "Card (POS machine)", help: "Customer pays with a debit card on your POS machine." },
  { id: "transfer", label: "Bank transfer", help: "Customer sends money to your account from their phone." },
  { id: "credit", label: "Credit (pay later)", help: "Customer takes the goods now and pays later. It shows as a balance on their account." },
  { id: "mixed", label: "Split payment", help: "One sale paid with more than one method, e.g. part cash, part transfer." },
];

export function PaymentSettingsCard({ enabledPaymentMethods, setEnabledPaymentMethods }: PaymentSettingsCardProps) {
  const { updateStoreProfile } = useStore();
  const { showSaved, flashSaved } = useSavedFlash();

  // Each row saves immediately on toggle rather than sitting behind an edit/save mode — matches how the rest of the Payment…
  // Rationale: docs/CLIENT_COMMENTS.md#line-components-settings-store-payment-settings-card-tsx-L37
  const toggleMethod = (id: string, checked: boolean) => {
    const next = checked ? [...enabledPaymentMethods, id] : enabledPaymentMethods.filter((m) => m !== id);
    setEnabledPaymentMethods(next);
    void updateStoreProfile({ enabled_payment_methods: JSON.stringify(next) });
    flashSaved();
  };

  return (
    <SettingsCard
      title="Accepted at checkout"
      description="Cashiers only see the methods you switch on."
      action={<SavedPill show={showSaved} />}
    >
      {PAYMENT_METHODS.map((method) => (
        <SettingRow key={method.id} title={method.label} titleId={`method-${method.id}-label`} description={method.help}>
          <Switch
            id={`method-${method.id}`}
            aria-labelledby={`method-${method.id}-label`}
            checked={enabledPaymentMethods.includes(method.id)}
            onCheckedChange={(checked) => toggleMethod(method.id, checked)}
          />
        </SettingRow>
      ))}
    </SettingsCard>
  );
}
