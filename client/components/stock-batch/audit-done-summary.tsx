import { CheckCircle2 } from "lucide-react";
import { AuditDeviceShortfalls } from "./audit-device-shortfalls";

export function AuditDoneSummary({ counted, adjusted }: { counted: number; adjusted: number }) {
  return (
    <div className="text-center py-10 animate-in zoom-in-95 duration-500">
      <div className="w-16 h-16 rounded-full bg-emerald-500/10 text-emerald-700 flex items-center justify-center mx-auto mb-4">
        <CheckCircle2 className="w-8 h-8" />
      </div>
      <div className="text-[18px] font-semibold mb-1.5">Audit submitted</div>
      <div className="text-[13px] text-muted-foreground mb-6">
        {counted} items counted · {adjusted} adjusted
      </div>
      {adjusted > 0 && <AuditDeviceShortfalls />}
    </div>
  );
}
