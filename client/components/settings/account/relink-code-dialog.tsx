"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { ResponsiveModal } from "@/components/ui/responsive-modal";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/lib/context/auth-context";
import { useStore } from "@/lib/context/store-context";
import { useGenerateRelinkCodeMutation } from "@/lib/hooks/use-sessions";
import { formatDateSafe } from "@/lib/utils/date-utils";

export function formatCountdown(msRemaining: number) {
  const totalSeconds = Math.max(0, Math.ceil(msRemaining / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  return `${minutes}:${seconds}`;
}

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

export function RelinkCodeDialog() {
  const { user, isCloudLinked, isImpersonating } = useAuth();
  const { activeStoreId, availableStores = [] } = useStore();
  const generate = useGenerateRelinkCodeMutation();
  const [open, setOpen] = useState(false);
  const [branchId, setBranchId] = useState<string | null>(null);
  const [issued, setIssued] = useState<{ code: string; expires_at: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const now = useNow(issued !== null);

  if (user?.role !== "store_owner" || !isCloudLinked || isImpersonating || !activeStoreId) {
    return null;
  }

  const selectedBranch = branchId ?? activeStoreId;

  const issueFor = async (storeId: string) => {
    setIssued(null);
    try {
      setIssued(await generate.mutateAsync(storeId));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't create a link code");
    }
  };

  const openDialog = () => {
    setOpen(true);
    setBranchId(activeStoreId);
    void issueFor(activeStoreId);
  };

  const handleCopy = () => {
    if (!issued) return;
    void navigator.clipboard.writeText(issued.code);
    setCopied(true);
    toast.success("Code copied");
    setTimeout(() => setCopied(false), 2000);
  };

  const remainingMs = issued ? new Date(issued.expires_at).getTime() - now : 0;
  const isExpired = issued !== null && remainingMs <= 0;

  return (
    <>
      <Button onClick={openDialog}>
        <Plus className="h-4 w-4" />
        Link a new device
      </Button>
      <ResponsiveModal
        open={open}
        onOpenChange={(next) => !next && setOpen(false)}
        title="Link a new device"
        className="sm:max-w-md"
        footer={
          <div className="flex justify-end gap-2 pb-4 sm:pb-0">
            <Button variant="outline" onClick={() => void issueFor(selectedBranch)} disabled={generate.isPending}>
              New code
            </Button>
            <Button onClick={() => setOpen(false)}>Done</Button>
          </div>
        }
      >
        <div className="space-y-4 py-2">
          {availableStores.length > 1 && (
            <div className="grid gap-2">
              <Label htmlFor="link-branch">The device will work as</Label>
              <Select
                value={selectedBranch}
                onValueChange={(id) => {
                  setBranchId(id);
                  void issueFor(id);
                }}
              >
                <SelectTrigger id="link-branch" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {availableStores.map((store) => (
                    <SelectItem key={store.id} value={store.id}>
                      {store.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
            <li>On the device, open Settings › Data &amp; sync and choose &quot;Have a re-link code?&quot;</li>
            <li>Enter this code:</li>
          </ol>
          <div className="rounded-2xl bg-slate-50 px-4 py-5 text-center dark:bg-slate-800/60">
            <div className="flex items-center justify-center gap-2">
              {generate.isPending || !issued ? (
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-label="Creating code" />
              ) : (
                <>
                  <span data-testid="relink-code-value" className="font-mono text-3xl font-bold tracking-[0.3em] select-all">
                    {issued.code}
                  </span>
                  <Button variant="ghost" size="icon" onClick={handleCopy} aria-label="Copy code" disabled={isExpired}>
                    {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  </Button>
                </>
              )}
            </div>
            {issued && (
              <p className={isExpired ? "mt-2 text-sm text-destructive" : "mt-2 text-sm text-muted-foreground"}>
                {isExpired
                  ? "This code has expired. Choose New code."
                  : `Expires in ${formatCountdown(remainingMs)} (at ${formatDateSafe(issued.expires_at, "dd/MM/yyyy HH:mm")}) · works once`}
              </p>
            )}
          </div>
        </div>
      </ResponsiveModal>
    </>
  );
}
