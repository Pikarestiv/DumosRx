"use client";

import * as React from "react";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { X } from "lucide-react";
import { ScrollFade } from "@/components/ui/scroll-fade";

const FOCUS_RING_ROOM = "-mx-1 px-1 -my-1 py-1";

export const KEEPS_MODAL_OPEN_ATTRIBUTE = "data-keeps-modal-open";

function isKeepOpenTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(`[${KEEPS_MODAL_OPEN_ATTRIBUTE}]`) !== null;
}

export function ResponsiveModalBody({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn("flex-1 min-h-0 overflow-y-auto stable-scrollbar", FOCUS_RING_ROOM, className)}
      {...props}
    />
  );
}

interface ResponsiveModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  children: React.ReactNode;
  /** Custom class for the content container */
  className?: string;
  /** Custom class for the header container */
  headerClassName?: string;
  /**
   * Action buttons rendered outside the scrollable area, pinned below the
   * content on mobile so they can't be scrolled out of view.
   */
  footer?: React.ReactNode;
  /** False limits swipe-down to the grab handle, so a form being typed into
   * survives a stray swipe; Esc, outside tap and the X still close it. */
  swipeToDismiss?: boolean;
  /** False prevents clicking or tapping outside the modal from closing it. */
  dismissOnOutsideClick?: boolean;
  onOpenAutoFocus?: (event: Event) => void;
  headerActions?: React.ReactNode;
}

export function ResponsiveModal({
  open,
  onOpenChange,
  title,
  description,
  children,
  className,
  headerClassName,
  footer,
  swipeToDismiss = true,
  dismissOnOutsideClick = true,
  onOpenAutoFocus,
  headerActions,
}: ResponsiveModalProps) {
  const isDesktop = useMediaQuery("(min-width: 768px)");
  // Renders nothing until hydrated so only one of Dialog/Drawer ever mounts.
  // Rationale: docs/CLIENT_COMMENTS.md#line-components-ui-responsive-modal-tsx-L52
  const mounted = useHydrated();

  if (!mounted) return null;

  const keepOpenOrDismiss = (blockAll: boolean) => (event: Event) => {
    if (blockAll || isKeepOpenTarget(event.target)) event.preventDefault();
  };

  // A full-bleed drawer (px-0/p-0) has no padding to borrow, so its content owns the inset.
  const callerRemovedDrawerInset = /(^|\s)px?-0(\s|$)/.test(className ?? "");

  if (isDesktop) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          className={cn(className, "p-6")}
          onOpenAutoFocus={onOpenAutoFocus}
          onPointerDownOutside={keepOpenOrDismiss(!dismissOnOutsideClick)}
          onInteractOutside={keepOpenOrDismiss(!dismissOnOutsideClick)}
        >
          {headerActions && <div className="absolute top-2.5 right-11 flex items-center gap-2">{headerActions}</div>}
          <DialogHeader className={cn(headerActions && "pr-24", headerClassName)}>
            <DialogTitle>{title}</DialogTitle>
            {description && (
              <DialogDescription>{description}</DialogDescription>
            )}
          </DialogHeader>
          <div className={cn("responsive-modal-fields flex flex-col flex-1 min-h-0 overflow-hidden", FOCUS_RING_ROOM)}>
            {children}
          </div>
          {footer}
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      handleOnly={!swipeToDismiss}
      repositionInputs={false}
      dismissible={dismissOnOutsideClick}
    >
      <DrawerContent
        className={cn("max-h-[90vh] flex flex-col px-4", className)}
        style={{
          bottom: "var(--kb-inset, 0px)",
          maxHeight: "calc(var(--vv-height, 100dvh) * 0.95)",
        }}
        onPointerDownOutside={keepOpenOrDismiss(!dismissOnOutsideClick)}
        onInteractOutside={keepOpenOrDismiss(!dismissOnOutsideClick || !swipeToDismiss)}
      >
        <DrawerHeader
          className={cn(
            "text-left mb-4 px-0 flex flex-row items-start justify-between [[data-keyboard-open]_&]:mb-1",
            headerClassName,
          )}
        >
          <div className="flex flex-col gap-2 sm:gap-0">
            <DrawerTitle>{title}</DrawerTitle>
            {description && (
              <DrawerDescription className="[[data-keyboard-open]_&]:hidden">
                {description}
              </DrawerDescription>
            )}
          </div>
          {headerActions && <div className="ml-auto mr-2 flex items-center gap-2">{headerActions}</div>}
          <button
            type="button"
            className="p-1"
            onClick={() => onOpenChange(false)}
          >
            <X className="h-5 w-5 opacity-70" />
            <span className="sr-only">Close</span>
          </button>
        </DrawerHeader>
        <ScrollFade
          containerClassName="responsive-modal-fields flex-1"
          className={cn("-my-1 py-1", !callerRemovedDrawerInset && "-mx-1 px-1")}
        >
          {children}
        </ScrollFade>
        {footer && <div className="pt-4 pb-2 shrink-0 [[data-keyboard-open]_&]:pt-1 [[data-keyboard-open]_&]:pb-1">{footer}</div>}
      </DrawerContent>
    </Drawer>
  );
}
