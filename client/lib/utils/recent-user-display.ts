import type { RecentUser } from "@/lib/types/user";

const AVATAR_ACCENTS = [
  {
    ring: "group-hover:ring-primary/40 group-focus-visible:ring-primary/40",
    glow: "bg-primary/30",
    text: "text-primary",
  },
  {
    ring: "group-hover:ring-violet-500/40 group-focus-visible:ring-violet-500/40",
    glow: "bg-violet-500/30",
    text: "text-violet-600 dark:text-violet-400",
  },
  {
    ring: "group-hover:ring-amber-500/40 group-focus-visible:ring-amber-500/40",
    glow: "bg-amber-500/30",
    text: "text-amber-600 dark:text-amber-400",
  },
  {
    ring: "group-hover:ring-emerald-500/40 group-focus-visible:ring-emerald-500/40",
    glow: "bg-emerald-500/30",
    text: "text-emerald-600 dark:text-emerald-400",
  },
  {
    ring: "group-hover:ring-rose-500/40 group-focus-visible:ring-rose-500/40",
    glow: "bg-rose-500/30",
    text: "text-rose-600 dark:text-rose-400",
  },
  {
    ring: "group-hover:ring-sky-500/40 group-focus-visible:ring-sky-500/40",
    glow: "bg-sky-500/30",
    text: "text-sky-600 dark:text-sky-400",
  },
];

export function avatarAccentFor(userId: string) {
  let hash = 0;
  for (const char of userId) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return AVATAR_ACCENTS[Math.abs(hash) % AVATAR_ACCENTS.length];
}

export function pickerDisplayNames(users: RecentUser[]): Map<string, string> {
  const firstNameCounts = new Map<string, number>();
  for (const user of users) {
    const key = user.first_name.trim().toLowerCase();
    firstNameCounts.set(key, (firstNameCounts.get(key) ?? 0) + 1);
  }
  return new Map(
    users.map((user) => {
      const shared = (firstNameCounts.get(user.first_name.trim().toLowerCase()) ?? 0) > 1;
      const initial = user.last_name?.trim().charAt(0).toUpperCase();
      return [user.id, shared && initial ? `${user.first_name} ${initial}.` : user.first_name];
    }),
  );
}
