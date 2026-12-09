import type React from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";

interface Props {
  isEditing: boolean;
  noun: string;
  hideAddAnother?: boolean;
  isSubmitting: boolean;
  onCancel: () => void;
  onAddAnother: (e: React.MouseEvent) => void;
}

function shortcutHint(isEditing: boolean, hideAddAnother?: boolean) {
  const action = isEditing ? "save" : "add";
  const isApple = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent);
  const mod = isApple ? "⌘" : "Ctrl+";
  const enter = isApple ? "↵" : "Enter";
  const shift = isApple ? "⇧" : "Shift+";
  return hideAddAnother ? `${mod}${enter} ${action}` : `${mod}${enter} ${action} · ${shift}${mod}${enter} ${action} and start another`;
}

export function AddProductDialogFooter({ isEditing, noun, hideAddAnother, isSubmitting, onCancel, onAddAnother }: Props) {
  const verb = isEditing ? "Update" : "Add";
  return (
    <DialogFooter className="flex-shrink-0 items-center gap-2 border-t bg-background p-4 sm:justify-between sm:p-0 sm:pt-4 [[data-keyboard-open]_&]:py-2">
      <span className="hidden text-xs text-muted-foreground sm:inline">{shortcutHint(isEditing, hideAddAnother)}</span>
      <div className={`grid w-full gap-2 sm:flex sm:w-auto ${hideAddAnother ? "grid-cols-1" : "grid-cols-2 [[data-keyboard-open]_&]:grid-cols-1"}`}>
        <Button type="button" variant="ghost" className="hidden sm:inline-flex" onClick={onCancel} disabled={isSubmitting}>
          Cancel
        </Button>
        {!hideAddAnother && (
          <Button
            type="button"
            variant="outline"
            className="border-accent text-accent hover:bg-accent/10 hover:text-primary [[data-keyboard-open]_&]:hidden sm:[[data-keyboard-open]_&]:inline-flex"
            onClick={onAddAnother}
            disabled={isSubmitting}
          >
            <span className="sm:hidden">{verb} &amp; next</span>
            <span className="hidden sm:inline">{isEditing ? "Update" : "Save"} &amp; add another</span>
          </Button>
        )}
        <Button type="submit" form="add-product-form" className="bg-accent hover:bg-accent/90" disabled={isSubmitting}>
          {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {verb} {noun}
        </Button>
      </div>
    </DialogFooter>
  );
}
