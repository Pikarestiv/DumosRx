import { MessageCircle } from "lucide-react";
import { ToneText } from "@/components/admin/stores/list/store-list-cells";
import { adminUserDetailPath } from "@/lib/admin-routes";
import { signInLine } from "@/lib/admin/user-row-format";
import { whatsappLink } from "@/lib/storefront-product";
import type { AdminUser } from "@/lib/types/admin";

export const SUB = "text-sm text-slate-500 dark:text-slate-400";

export function UserNameLink({ user, onOpen, suffix }: { user: AdminUser; onOpen: () => void; suffix?: string }) {
  return (
    <a
      href={adminUserDetailPath(user.id)}
      onClick={(event) => {
        event.stopPropagation();
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        onOpen();
      }}
      className="rounded-sm font-semibold text-slate-900 hover:text-indigo-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-slate-100 dark:hover:text-indigo-400"
    >
      {user.name}
      {suffix && <span className="font-normal text-slate-500 dark:text-slate-400"> {suffix}</span>}
    </a>
  );
}

export function SignInOffChip({ user, label = "Sign-in off" }: { user: AdminUser; label?: string }) {
  if (user.status === "Active") return null;
  return <span className="rounded-full bg-rose-50 px-2 py-0.5 text-xs font-semibold text-rose-800 dark:bg-rose-950 dark:text-rose-300">{label}</span>;
}

export function WhatsAppIconLink({ user }: { user: AdminUser }) {
  const href = whatsappLink(user.owner_whatsapp);
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`WhatsApp ${user.name}`}
      onClick={(event) => event.stopPropagation()}
      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-500/10"
    >
      <MessageCircle className="h-5 w-5" aria-hidden />
    </a>
  );
}

export function SignInCell({ user, now }: { user: AdminUser; now: Date }) {
  const line = signInLine(user, now);
  return (
    <div className="flex flex-col">
      <ToneText line={{ text: line.text, tone: line.tone }} className="text-base" />
      {line.note && <span className={SUB}>{line.note}</span>}
    </div>
  );
}
