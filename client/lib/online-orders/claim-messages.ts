import { formatDateSafe } from "@/lib/utils/date-utils";
import type { OnlineOrderHolder } from "@/lib/types/online-order";

export const OFFLINE_MESSAGE = "Online orders need an internet connection, so two people can't fulfil the same one.";
export const NOTHING_RECORDED = "Nothing has been recorded.";
export const UNKNOWN_RESULT_MESSAGE =
  "We couldn't confirm with the server whether this order was fulfilled. Reconnect to check. Nothing has been recorded on this till.";

export interface ApiFailure {
  status?: number;
  code?: string;
  message: string;
  holder?: OnlineOrderHolder | null;
  fulfilledBy?: string | null;
  fulfilledDeviceLabel?: string | null;
  fulfilledAt?: string | null;
}

export function readApiFailure(error: unknown): ApiFailure {
  const e = (error ?? {}) as { status?: number; code?: string; message?: string; details?: Record<string, unknown> };
  const d = e.details ?? {};
  const text = (key: string) => (typeof d[key] === "string" ? (d[key] as string) : null);
  return {
    status: e.status,
    code: e.code,
    message: text("message") ?? e.message ?? "Request failed",
    holder: (d.holder as OnlineOrderHolder | null | undefined) ?? null,
    fulfilledBy: text("fulfilled_by"),
    fulfilledDeviceLabel: text("fulfilled_device_label"),
    fulfilledAt: text("fulfilled_at"),
  };
}

// No answer, or a gateway/server failure: whether the server committed is unknown.
export const isNoAnswer = (failure: ApiFailure) => failure.status === undefined || failure.status >= 500;

export function holderMessage(holder: OnlineOrderHolder | null | undefined): string {
  if (!holder) return "Someone else is handling this order.";
  return `${holder.user_name ?? "Someone"} is handling this on ${holder.device_label || "Unnamed device"}.`;
}

export function refusalMessage(failure: ApiFailure): string {
  switch (failure.code) {
    case "claimed":
      return failure.holder ? holderMessage(failure.holder) : failure.message;
    case "not_pending":
      return failure.fulfilledBy
        ? `Already fulfilled by ${failure.fulfilledBy} on ${failure.fulfilledDeviceLabel ?? "Unnamed device"} at ${formatDateSafe(failure.fulfilledAt ?? "", "dd/MM/yyyy HH:mm", "")}.`
        : failure.message;
    case "claim_expired":
      return `Your hold on this order lapsed. ${NOTHING_RECORDED}`;
    case "claim_lost":
      return `Someone else now holds this order. ${NOTHING_RECORDED}`;
    case "forbidden":
      return "You don't have permission to do this. Ask a manager.";
    case "claim_hold_limit":
      return "This order has been held for 30 minutes. Claim it again to continue.";
    case undefined:
    default:
      return failure.message;
  }
}
