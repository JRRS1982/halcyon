-- Budget salary and pension income is take-home pay: the tax came off before
-- it reached the bank. Sync used to add those rows to a plan as taxable, the
-- column default, so the plan took income tax off them a second time. This
-- corrects the rows Sync had already made. What Sync adds from now on is set
-- in the application code, not here.
--
-- Only rows Sync made are touched. A row added by hand in the plan has no
-- categoryId, and a deleted row's categoryId is cleared, so neither can join.
-- A row that is already untaxed is left as it is. Running this twice changes
-- nothing the second time.
UPDATE "PlanIncome" AS income
SET "taxable" = false
FROM "Category" AS category
WHERE category."id" = income."categoryId"
  AND category."section" IN ('SALARY', 'PENSIONS')
  AND income."taxable" = true;
