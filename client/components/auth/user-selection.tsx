import { useState } from "react";
import { RecentUser } from "@/lib/context/auth-context";
import { getUserInitials, cn } from "@/lib/utils";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { motion } from "framer-motion";
import { Plus, X } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useLastNonNull } from "@/lib/hooks/use-last-non-null";
import { useOptionalStore } from "@/lib/context/store-context";
import {
  avatarAccentFor,
  pickerDisplayNames,
} from "@/lib/utils/recent-user-display";

interface UserSelectionProps {
  recentUsers: RecentUser[];
  onSelectUser: (user: RecentUser) => void;
  onRemoveUser?: (id: string) => void;
  onLoginAsOther: () => void;
  onSetUpNewDevice?: () => void;
}

const listVariants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.07, delayChildren: 0.1 } },
};

const tileVariants = {
  hidden: { opacity: 0, y: 16, scale: 0.9 },
  show: { opacity: 1, y: 0, scale: 1 },
};

// Netflix/Apple-TV-style profile picker:
// Rationale: docs/CLIENT_COMMENTS.md#line-components-auth-user-selection-tsx-L63
export function UserSelection({
  recentUsers,
  onSelectUser,
  onRemoveUser,
  onLoginAsOther,
  onSetUpNewDevice,
}: UserSelectionProps) {
  const [removingUser, setRemovingUser] = useState<RecentUser | null>(null);
  // ConfirmDialog keeps rendering through its exit animation after removingUser is nulled on confirm/close - keep the last r…
  // Rationale: docs/CLIENT_COMMENTS.md#line-components-auth-user-selection-tsx-L75
  const removingUserDisplay = useLastNonNull(removingUser);
  const [isManaging, setIsManaging] = useState(false);
  const storeProfile = useOptionalStore()?.storeProfile;
  const storeLine = [storeProfile?.name, storeProfile?.location]
    .filter(Boolean)
    .join(" · ");
  const displayNames = pickerDisplayNames(recentUsers);
  const canManage = !!onRemoveUser && recentUsers.length > 0;

  const isSingle = recentUsers.length <= 1;
  const avatarSize = isSingle
    ? "h-28 w-28 sm:h-32 sm:w-32"
    : "h-20 w-20 sm:h-24 sm:w-24";
  // Tile width must be >= the avatar's own width at every breakpoint.
  // Rationale: docs/CLIENT_COMMENTS.md#line-components-auth-user-selection-tsx-L95
  const tileWidth = isSingle ? "w-28 sm:w-32" : "w-20 sm:w-24";

  return (
    <motion.div
      initial={{ opacity: 0, x: -20 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -20 }}
      className="flex-1 flex flex-col justify-between sm:justify-start space-y-6 sm:space-y-8"
    >
      <div className="text-center space-y-1.5 pb-1 pt-4 sm:pt-0">
        {storeLine && (
          <p className="truncate text-xs font-medium text-muted-foreground">
            {storeLine}
          </p>
        )}
        <h2 className="text-2xl font-semibold tracking-tight text-foreground">
          Welcome back
        </h2>
        <p className="text-sm text-muted-foreground font-medium">
          {isSingle
            ? "Select your profile to continue"
            : "Who's using this device?"}
        </p>
      </div>

      <div className="flex-1 flex flex-col justify-center sm:block">
        <motion.div
          variants={listVariants}
          initial="hidden"
          animate="show"
          // Grid, not flex-wrap: flex-wrap re-centers each wrapped row independently, so a trailing row with just one or two tiles (…
          // Rationale: docs/CLIENT_COMMENTS.md#line-components-auth-user-selection-tsx-L131
          className={cn(
            isSingle
              ? "flex justify-center gap-x-8"
              : "grid grid-cols-3 justify-items-center gap-x-3 gap-y-6 sm:gap-x-4",
          )}
        >
          {recentUsers.map((user) => {
            const accent = avatarAccentFor(user.id);
            return (
              <motion.div
                key={user.id}
                variants={tileVariants}
                className={cn("group relative", tileWidth)}
              >
                {/* A plain button, not motion.button: — docs/CLIENT_COMMENTS.md#block-components-auth-user-selection-tsx-L152 */}
                <button
                  type="button"
                  onClick={() => onSelectUser(user)}
                  disabled={isManaging}
                  className="flex w-full flex-col items-center gap-3 transition-transform focus:outline-none active:scale-[0.94] disabled:cursor-default disabled:active:scale-100"
                >
                  <div className="relative flex items-center justify-center">
                    <div
                      className={cn(
                        "absolute inset-0 scale-90 rounded-full blur-xl opacity-0 transition-all duration-300 group-hover:scale-110 group-hover:opacity-100 group-focus-visible:scale-110 group-focus-visible:opacity-100",
                        accent.glow,
                      )}
                    />
                    <Avatar
                      className={cn(
                        "relative shadow-[0_2px_10px_rgba(0,0,0,0.1),0_-1px_3px_rgba(0,0,0,0.04)] ring-2 ring-black/5 dark:ring-white/10 transition-all duration-300 group-hover:scale-105 group-hover:ring-4 group-focus-visible:scale-105 group-focus-visible:ring-4 bg-card",
                        accent.ring,
                        avatarSize,
                      )}
                    >
                      <AvatarFallback
                        className={cn(
                          "bg-muted/60 font-bold",
                          accent.text,
                          isSingle
                            ? "text-3xl sm:text-4xl"
                            : "text-xl sm:text-2xl",
                        )}
                      >
                        {getUserInitials(user.first_name, user.last_name)}
                      </AvatarFallback>
                    </Avatar>
                  </div>
                  <div className="w-full space-y-1 text-center">
                    <p className="truncate text-sm font-semibold text-foreground/80 transition-colors group-hover:text-foreground">
                      {displayNames.get(user.id)}
                    </p>
                    <span
                      className={cn(
                        "inline-block truncate rounded-full bg-muted/70 px-2 py-0.5 text-[10px] font-medium capitalize text-muted-foreground",
                      )}
                    >
                      {user.role.replace(/_/g, " ")}
                    </span>
                  </div>
                </button>
                {onRemoveUser && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setRemovingUser(user);
                    }}
                    className={cn(
                      "group/remove absolute -top-1 -right-1 z-10 flex size-5 items-center justify-center rounded-full transition-opacity focus:outline-none pointer-coarse:-top-3 pointer-coarse:-right-3 pointer-coarse:size-11",
                      isManaging
                        ? "opacity-100"
                        : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:hidden",
                    )}
                    aria-label={`Remove ${user.first_name} from this device`}
                    title="Remove from this device"
                  >
                    <span className="flex size-5 items-center justify-center rounded-full bg-muted text-muted-foreground shadow-sm transition-colors group-hover/remove:bg-destructive group-hover/remove:text-destructive-foreground group-focus-visible/remove:ring-2 group-focus-visible/remove:ring-ring pointer-coarse:size-6">
                      <X className="size-3" />
                    </span>
                  </button>
                )}
              </motion.div>
            );
          })}

          <motion.button
            variants={tileVariants}
            whileTap={{ scale: 0.94 }}
            onClick={onLoginAsOther}
            className={cn(
              "group flex flex-col items-center gap-3 focus:outline-none",
              tileWidth,
            )}
          >
            <div
              className={cn(
                "flex items-center justify-center rounded-full border-2 border-dashed border-muted-foreground/30 text-muted-foreground/50 transition-all duration-300 group-hover:scale-105 group-hover:border-primary/50 group-hover:text-primary group-focus-visible:scale-105 group-focus-visible:border-primary/50 group-focus-visible:text-primary",
                avatarSize,
              )}
            >
              <Plus className="h-7 w-7 sm:h-8 sm:w-8" />
            </div>
            <p className="text-sm font-medium text-muted-foreground transition-colors group-hover:text-foreground">
              Someone else
            </p>
          </motion.button>
        </motion.div>

        {canManage && (
          <div className="mt-4 flex justify-center">
            <button
              type="button"
              onClick={() => setIsManaging((managing) => !managing)}
              className="min-h-11 rounded-md px-4 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {isManaging ? "Done" : "Manage"}
            </button>
          </div>
        )}
      </div>

      {onSetUpNewDevice && (
        <p className="flex flex-wrap items-center justify-center gap-x-1 text-center text-xs text-muted-foreground pb-2 sm:pb-0">
          Not your store?{" "}
          <button
            type="button"
            onClick={onSetUpNewDevice}
            className="inline-flex min-h-11 items-center px-1 text-primary hover:underline font-medium bg-transparent border-0 cursor-pointer"
          >
            Set up as new device
          </button>
        </p>
      )}

      <ConfirmDialog
        open={!!removingUser}
        onOpenChange={(open) => !open && setRemovingUser(null)}
        onConfirm={() => {
          if (removingUser) onRemoveUser?.(removingUser.id);
          setRemovingUser(null);
        }}
        title="Remove from this screen"
        description={`Remove ${removingUserDisplay?.first_name}'s quick-login tile from this device? Their account stays active - they can still sign back in with their username and PIN, and they'll reappear here after that.`}
        confirmLabel="Remove"
        variant="destructive"
      />
    </motion.div>
  );
}
