import type { CategoryDto } from "./api";

/** "Category › Subcategory" labels so the picker reads like the shop's menu. */
export function categoryOptions(categories: CategoryDto[]): { value: string; label: string }[] {
  const byId = new Map(categories.map((category) => [category.id, category]));
  const label = (category: CategoryDto): string =>
    category.parentId && byId.get(category.parentId)
      ? `${label(byId.get(category.parentId)!)} › ${category.name}`
      : category.name;
  const parents = new Set(categories.map((category) => category.parentId).filter(Boolean));
  // Only the most specific categories can hold products.
  return categories
    .filter((category) => !parents.has(category.id))
    .map((category) => ({ value: category.id, label: label(category) }))
    .sort((a, b) => a.label.localeCompare(b.label));
}
