import { categoryKey } from "./normalize";

type Named = { label: string; section: string };

/**
 * How to name each of `categories` where the section is not already in view:
 * its label alone, or "Insurance · Variable" when one in another section
 * has that name.
 */
export function categoryNamer(
  categories: readonly Named[],
): (category: Named) => string {
  const sectionsOf = new Map<string, Set<string>>();
  for (const { label, section } of categories) {
    const key = categoryKey(label);
    sectionsOf.set(key, (sectionsOf.get(key) ?? new Set()).add(section));
  }
  return ({ label, section }) =>
    (sectionsOf.get(categoryKey(label))?.size ?? 0) > 1
      ? `${label} · ${section}`
      : label;
}
