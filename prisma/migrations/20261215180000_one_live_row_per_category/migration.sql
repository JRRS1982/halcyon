-- One live budget row per category per month, and one live category per
-- (user, type, section, name). Both were only ever a habit of the code: two
-- renders of /budget at once each inserted the month's missing rows, so every
-- category showed twice with its whole actual on both (production, Oct 2026).
--
-- Existing duplicates go first. A row is "filled" when it holds a budget, a
-- note or a typed actual. In each duplicate group the filled row stays and the
-- empty ones are soft-deleted; with none filled, the oldest stays. Duplicate
-- categories fold into one, and their transactions, budget rows and plan rows
-- follow it. Then each row left in another section than its category's moves to
-- the category's section, with its amounts and note as they are.
--
-- Where a group has more than one filled row, choosing is the owner's decision:
-- the migration stops, and since it runs as one transaction nothing changes.
-- `pnpm report:budget-duplicates` lists those groups beforehand, from the same
-- rules (prisma/reports/budget-duplicates.sql). Recovery is in
-- docs/features/budget.md, "One row per category per month".
--
-- Rollback: drop the two indexes. The soft-deleted rows keep their values;
-- the rows that followed a surviving category do not remember the old one, nor
-- the moved rows their old section (the report, run beforehand, lists both).

-- Nothing may add a duplicate between the clean-up and the indexes.
LOCK TABLE "Category", "BudgetItem", "Transaction", "PlanIncome", "PlanExpense"
  IN SHARE ROW EXCLUSIVE MODE;

-- Every live category and the one it folds into: itself, unless another has
-- the same name. The one in use wins, then the oldest.
CREATE TEMP TABLE category_choice ON COMMIT DROP AS
WITH live AS (
  SELECT c."id", c."userId", c."type", c."section", c."createdAt",
    lower(btrim(regexp_replace(c."label", '\s+', ' ', 'g'))) AS name,
    EXISTS (SELECT 1 FROM "Transaction" t
            WHERE t."categoryId" = c."id" AND t."deletedAt" IS NULL)
    OR EXISTS (SELECT 1 FROM "BudgetItem" b
               WHERE b."categoryId" = c."id" AND b."deletedAt" IS NULL
                 AND (b."budget" <> 0 OR b."actual" <> 0
                      OR btrim(coalesce(b."notes", '')) <> ''))
    OR EXISTS (SELECT 1 FROM "PlanIncome" i
               WHERE i."categoryId" = c."id" AND i."deletedAt" IS NULL)
    OR EXISTS (SELECT 1 FROM "PlanExpense" e
               WHERE e."categoryId" = c."id" AND e."deletedAt" IS NULL) AS is_used
  FROM "Category" c
  WHERE c."deletedAt" IS NULL
)
SELECT "id",
  first_value("id") OVER (
    PARTITION BY "userId", "type", "section", name
    ORDER BY is_used DESC, "createdAt", "id"
  ) AS keep_id
FROM live;

-- Every live budget row that shares its month and category with another.
CREATE TEMP TABLE budget_choice ON COMMIT DROP AS
WITH filled AS (
  SELECT b."id", b."periodId", b."createdAt",
    coalesce(c.keep_id, b."categoryId") AS category_id,
    b."budget" <> 0 OR b."actual" <> 0
      OR btrim(coalesce(b."notes", '')) <> '' AS is_filled
  FROM "BudgetItem" b
  LEFT JOIN category_choice c ON c."id" = b."categoryId"
  WHERE b."deletedAt" IS NULL AND b."categoryId" IS NOT NULL
), placed AS (
  SELECT *,
    count(*) OVER (PARTITION BY "periodId", category_id) AS rows,
    count(*) FILTER (WHERE is_filled)
      OVER (PARTITION BY "periodId", category_id) AS filled_rows,
    row_number() OVER (PARTITION BY "periodId", category_id
                       ORDER BY is_filled DESC, "createdAt", "id") AS place
  FROM filled
)
SELECT "id", "periodId" AS group_id, category_id,
  CASE WHEN is_filled AND filled_rows > 1 THEN 'decide'
       WHEN place = 1 THEN 'keep'
       ELSE 'remove' END AS action
FROM placed WHERE rows > 1;

-- The same for plan rows: one per category per plan is already a rule there,
-- so two rows only meet when their categories fold together. A row is filled
-- when it has an amount, or repays a debt.
CREATE TEMP TABLE plan_choice ON COMMIT DROP AS
WITH filled AS (
  SELECT 'income' AS kind, i."id", i."planId", i."createdAt",
    c.keep_id AS category_id, i."annualAmount" <> 0 AS is_filled
  FROM "PlanIncome" i JOIN category_choice c ON c."id" = i."categoryId"
  WHERE i."deletedAt" IS NULL
  UNION ALL
  SELECT 'expense', e."id", e."planId", e."createdAt",
    c.keep_id, e."annualAmount" <> 0 OR e."liabilityId" IS NOT NULL
  FROM "PlanExpense" e JOIN category_choice c ON c."id" = e."categoryId"
  WHERE e."deletedAt" IS NULL
), placed AS (
  SELECT *,
    count(*) OVER (PARTITION BY kind, "planId", category_id) AS rows,
    count(*) FILTER (WHERE is_filled)
      OVER (PARTITION BY kind, "planId", category_id) AS filled_rows,
    row_number() OVER (PARTITION BY kind, "planId", category_id
                       ORDER BY is_filled DESC, "createdAt", "id") AS place
  FROM filled
)
SELECT kind, "id", "planId" AS group_id, category_id,
  CASE WHEN is_filled AND filled_rows > 1 THEN 'decide'
       WHEN place = 1 THEN 'keep'
       ELSE 'remove' END AS action
FROM placed WHERE rows > 1;

-- Every row that stays and sits in another section than its category. A move
-- cannot make a new duplicate: rows are counted per category above, whatever
-- section each sits in, and no category changes section here. Categories fold
-- only within a section, so the one a row follows has the same section.
--
-- A row whose category has since switched between income and expense cannot
-- take its section without switching too, which would change that month's
-- totals. Those stay; the report lists them.
CREATE TEMP TABLE section_choice ON COMMIT DROP AS
SELECT b."id", k."section" AS to_section, b."type"::text = k."type"::text AS can_move
FROM "BudgetItem" b
JOIN "Category" k ON k."id" = b."categoryId"
WHERE b."deletedAt" IS NULL AND b."section" IS DISTINCT FROM k."section"
  AND b."id" NOT IN (SELECT "id" FROM budget_choice WHERE action = 'remove');

-- Counts only: this text reaches a public CI log.
DO $$
DECLARE undecided integer;
BEGIN
  SELECT count(*) INTO undecided FROM (
    SELECT DISTINCT 'budget', group_id, category_id FROM budget_choice WHERE action = 'decide'
    UNION ALL
    SELECT DISTINCT kind, group_id, category_id FROM plan_choice WHERE action = 'decide'
  ) groups;
  IF undecided > 0 THEN
    RAISE EXCEPTION 'Nothing was changed: % duplicate group(s) need the owner''s decision. Run pnpm report:budget-duplicates to list them.', undecided;
  END IF;
END $$;

UPDATE "BudgetItem" SET "deletedAt" = now()
WHERE "id" IN (SELECT "id" FROM budget_choice WHERE action = 'remove');

-- A plan's deleted rows let go of their category, as the app's deletes do:
-- the unique index on (planId, categoryId) counts them.
UPDATE "PlanIncome" SET "deletedAt" = now(), "categoryId" = NULL
WHERE "id" IN (SELECT "id" FROM plan_choice WHERE kind = 'income' AND action = 'remove');
UPDATE "PlanExpense" SET "deletedAt" = now(), "categoryId" = NULL
WHERE "id" IN (SELECT "id" FROM plan_choice WHERE kind = 'expense' AND action = 'remove');
UPDATE "PlanIncome" i SET "categoryId" = NULL
FROM category_choice c
WHERE i."deletedAt" IS NOT NULL AND i."categoryId" IN (c."id", c.keep_id) AND c."id" <> c.keep_id;
UPDATE "PlanExpense" e SET "categoryId" = NULL
FROM category_choice c
WHERE e."deletedAt" IS NOT NULL AND e."categoryId" IN (c."id", c.keep_id) AND c."id" <> c.keep_id;

UPDATE "Transaction" t SET "categoryId" = c.keep_id
FROM category_choice c WHERE t."categoryId" = c."id" AND c."id" <> c.keep_id;
UPDATE "BudgetItem" b SET "categoryId" = c.keep_id
FROM category_choice c WHERE b."categoryId" = c."id" AND c."id" <> c.keep_id;
UPDATE "PlanIncome" i SET "categoryId" = c.keep_id
FROM category_choice c WHERE i."categoryId" = c."id" AND c."id" <> c.keep_id;
UPDATE "PlanExpense" e SET "categoryId" = c.keep_id
FROM category_choice c WHERE e."categoryId" = c."id" AND c."id" <> c.keep_id;

UPDATE "Category" SET "deletedAt" = now()
WHERE "id" IN (SELECT "id" FROM category_choice WHERE "id" <> keep_id);

UPDATE "BudgetItem" b SET "section" = s.to_section
FROM section_choice s WHERE b."id" = s."id" AND s.can_move;

-- Partial, like BalanceItem_period_account_live: deleted rows must not block
-- adding the same thing again. Null categoryIds (blank and account-keyed rows)
-- never collide.
CREATE UNIQUE INDEX "BudgetItem_period_category_live"
  ON "BudgetItem" ("periodId", "categoryId") WHERE "deletedAt" IS NULL;

-- The name as categoryKey compares it (src/lib/categories/normalize.ts).
CREATE UNIQUE INDEX "Category_user_type_section_name_live"
  ON "Category" ("userId", "type", "section",
    (lower(btrim(regexp_replace("label", '\s+', ' ', 'g')))))
  WHERE "deletedAt" IS NULL;
