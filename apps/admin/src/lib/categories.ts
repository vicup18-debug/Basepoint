import type { AdminCategoryRow } from "@sidi/shared";

/** Sub-categories under a top category, in menu order ("Fresh food" → Fruit, Vegetables…). */
export function subsOf(top: AdminCategoryRow | undefined): { id: string; name: string }[] {
  return top ? top.groups.flatMap((group) => group.subs) : [];
}

/** Every sub-category as "Fresh food · Fruit", for one dropdown. */
export function leafOptions(rows: AdminCategoryRow[]): { value: string; label: string }[] {
  return rows.flatMap((top) => subsOf(top).map((sub) => ({ value: sub.id, label: `${top.name} · ${sub.name}` })));
}
