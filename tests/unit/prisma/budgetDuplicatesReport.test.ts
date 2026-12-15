import { readFileSync } from "node:fs";

const flat = (sql: string) => sql.replace(/\s+/g, " ").trim();
const migration = readFileSync(
  "prisma/migrations/20261215180000_one_live_row_per_category/migration.sql",
  "utf8",
);
const report = flat(
  readFileSync("prisma/reports/budget-duplicates.sql", "utf8"),
);

// The harm: the owner reads a report that says "safe to merge", and the
// migration then removes a different row, or stops the release.
describe("the duplicates report follows the migration's own rules", () => {
  it.each([
    "category_choice",
    "budget_choice",
    "plan_choice",
    "section_choice",
  ])("%s is the same query in both", (name) => {
    const [, query] =
      migration.match(
        new RegExp(`CREATE TEMP TABLE ${name} ON COMMIT DROP AS\n([^;]+);`),
      ) ?? [];

    expect(query).toBeDefined();
    expect(report).toContain(`${name} AS ( ${flat(query ?? "")} )`);
  });
});
