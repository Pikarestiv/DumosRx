"use client";

import { useEffect, useState } from "react";
import { SETTINGS_CARD_SURFACE, WRAP_ROW, WRAP_ROW_TEXT } from "@/components/settings/shared/settings-card";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Skeleton } from "@/components/ui/skeleton";
import { Phone, Mail } from "lucide-react";
import { useAccountManager } from "@/lib/hooks/use-account-manager";
import { getUserInitials, cn } from "@/lib/utils";

// WhatsApp deep link needs digits only (no +, spaces, dashes); Nigerian numbers are commonly entered as 0803...
// Rationale: docs/CLIENT_COMMENTS.md#block-components-settings-store-contact-specialist-card-tsx-L11
function toWhatsAppLink(phone: string) {
  const digits = phone.replace(/\D/g, "");
  const withCountryCode = digits.startsWith("0") ? `234${digits.slice(1)}` : digits;
  return `https://wa.me/${withCountryCode}`;
}

export function ContactSpecialistCard({ title = "Questions about your plan? Talk to your account manager" }: { title?: string }) {
  const { data, isLoading } = useAccountManager();
  const manager = data?.data;
  const [highlighted, setHighlighted] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined" && window.location.hash === "#contact-specialist") {
      const startTimer = setTimeout(() => setHighlighted(true), 0);
      const el = document.getElementById("contact-specialist");
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
      const endTimer = setTimeout(() => setHighlighted(false), 3000);
      return () => {
        clearTimeout(startTimer);
        clearTimeout(endTimer);
      };
    }
  }, []);

  if (!isLoading && !manager) return null;

  const [firstName, ...rest] = manager ? manager.name.split(" ") : ["", ""];

  return (
    <section
      id="contact-specialist"
      aria-label="Your account manager"
      className={cn(
        SETTINGS_CARD_SURFACE,
        WRAP_ROW,
        "gap-4 px-5 py-4 transition-all duration-700 sm:px-6",
        highlighted && "ring-2 ring-primary",
      )}
    >
      {isLoading ? (
        <div className="flex items-center gap-3">
          <Skeleton className="h-11 w-11 shrink-0 rounded-full" />
          <div className="min-w-0 space-y-1.5">
            <Skeleton className="h-4 w-56" />
            <Skeleton className="h-3 w-44" />
          </div>
        </div>
      ) : (
        <>
          <div className={cn(WRAP_ROW_TEXT, "flex items-center gap-3")}>
            <Avatar className="h-11 w-11 shrink-0">
              <AvatarFallback className="bg-primary/10 font-medium text-primary">
                {getUserInitials(firstName, rest.join(" "))}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <p className="text-sm font-semibold">{title}</p>
              <p className="break-words text-sm text-muted-foreground">
                {[manager?.name, manager?.email, manager?.phone].filter(Boolean).join(" · ")}
              </p>
            </div>
          </div>
          {manager?.phone ? (
            <div className="flex shrink-0 items-center gap-2">
              <Button variant="outline" asChild>
                <a href={`tel:${manager.phone}`}>
                  <Phone className="h-4 w-4" />
                  Call
                </a>
              </Button>
              <Button variant="outline" asChild>
                <a href={toWhatsAppLink(manager.phone)} target="_blank" rel="noopener noreferrer">
                  WhatsApp
                </a>
              </Button>
            </div>
          ) : (
            <Button variant="outline" asChild className="shrink-0">
              <a href={`mailto:${manager?.email}`}>
                <Mail className="h-4 w-4" />
                Email
              </a>
            </Button>
          )}
        </>
      )}
    </section>
  );
}
