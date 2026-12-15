-- What the migration 20261215180000_one_live_row_per_category would do to this
-- database, one line per row it would keep, remove, move to its category's
-- section, or stop on. One read-only SELECT: run it with `pnpm report:budget-duplicates`, or paste it into the
-- Supabase SQL editor. It prints category names and amounts, never a note's
-- text.
--
-- The four "choice" queries are the migration's own, word for word; a test
-- fails if they drift (tests/unit/prisma/budgetDuplicatesReport.test.ts).
WITH category_choice AS (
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
  FROM live
), budget_choice AS (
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
  FROM placed WHERE rows > 1
), plan_choice AS (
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
  FROM placed WHERE rows > 1
), section_choice AS (
  SELECT b."id", k."section" AS to_section, b."type"::text = k."type"::text AS can_move
  FROM "BudgetItem" b
  JOIN "Category" k ON k."id" = b."categoryId"
  WHERE b."deletedAt" IS NULL AND b."section" IS DISTINCT FROM k."section"
    AND b."id" NOT IN (SELECT "id" FROM budget_choice WHERE action = 'remove')
), lines AS (
  SELECT coalesce(b.action, CASE WHEN s.can_move THEN 'move' ELSE 'leave' END) AS action,
    'budget row' AS what, p."label" AS place,
    r."label" AS name, r."type"::text AS type, r."section"::text AS section,
    CASE WHEN s.can_move THEN s.to_section::text END AS new_section,
    concat('budget ', r."budget",
      CASE WHEN r."actual" <> 0 THEN concat(', typed actual ', r."actual") END,
      CASE WHEN btrim(coalesce(r."notes", '')) <> '' THEN ', has a note' END,
      CASE WHEN NOT s.can_move THEN concat(', but its category is now in ', s.to_section) END
    ) AS holds,
    p."startDate" AS sort_date, coalesce(b.category_id, r."categoryId") AS category_id,
    r."createdAt", p."userId"
  FROM budget_choice b
  FULL JOIN section_choice s ON s."id" = b."id"
  JOIN "BudgetItem" r ON r."id" = coalesce(b."id", s."id")
  JOIN "FinancialPeriod" p ON p."id" = r."periodId"
  UNION ALL
  SELECT l.action, 'plan ' || l.kind, n."name",
    coalesce(i."label", e."label"), NULL, e."section"::text, NULL,
    concat('yearly ', coalesce(i."annualAmount", e."annualAmount"),
      CASE WHEN e."liabilityId" IS NOT NULL THEN ', repays a debt' END),
    NULL, l.category_id, coalesce(i."createdAt", e."createdAt"), n."userId"
  FROM plan_choice l
  LEFT JOIN "PlanIncome" i ON l.kind = 'income' AND i."id" = l."id"
  LEFT JOIN "PlanExpense" e ON l.kind = 'expense' AND e."id" = l."id"
  JOIN "Plan" n ON n."id" = l.group_id
  UNION ALL
  SELECT CASE WHEN c."id" = c.keep_id THEN 'keep' ELSE 'remove' END,
    'category', 'every month', k."label", k."type"::text, k."section"::text, NULL,
    concat((SELECT count(*) FROM "Transaction" t
            WHERE t."categoryId" = k."id" AND t."deletedAt" IS NULL), ' transactions, ',
           (SELECT count(*) FROM "BudgetItem" b
            WHERE b."categoryId" = k."id" AND b."deletedAt" IS NULL), ' budget rows'),
    NULL, c.keep_id, k."createdAt", k."userId"
  FROM category_choice c
  JOIN "Category" k ON k."id" = c."id"
  WHERE (SELECT count(*) FROM category_choice o WHERE o.keep_id = c.keep_id) > 1
)
SELECT
  CASE action WHEN 'decide' THEN 'YOU DECIDE' ELSE action END AS action,
  what, place, name, type, section, new_section, holds,
  "createdAt"::timestamp(0)::text AS created,
  left("userId"::text, 8) AS account
FROM lines
ORDER BY bool_or(action = 'decide') OVER (PARTITION BY what, place, category_id) DESC,
  what, sort_date, place, category_id, (action = 'remove'), "createdAt";
