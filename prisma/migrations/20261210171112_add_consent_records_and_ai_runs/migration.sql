-- CreateEnum
CREATE TYPE "AiSuggestStatus" AS ENUM ('RUNNING', 'DONE', 'FAILED');

-- CreateEnum
CREATE TYPE "ConsentPurpose" AS ENUM ('TERMS_AND_PRIVACY', 'AI_CATEGORY_SUGGESTIONS', 'MONTHLY_REMINDER');

-- CreateEnum
CREATE TYPE "ConsentAction" AS ENUM ('GRANTED', 'WITHDRAWN');

-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN     "aiNoFitAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "AiSuggestRun" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "importBatchId" UUID,
    "status" "AiSuggestStatus" NOT NULL DEFAULT 'RUNNING',
    "transactionIds" UUID[],
    "merchants" INTEGER NOT NULL DEFAULT 0,
    "suggested" INTEGER NOT NULL DEFAULT 0,
    "fromMemory" INTEGER NOT NULL DEFAULT 0,
    "noFit" INTEGER NOT NULL DEFAULT 0,
    "stopReason" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "AiSuggestRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConsentText" (
    "id" TEXT NOT NULL,
    "purpose" "ConsentPurpose" NOT NULL,
    "version" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConsentText_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConsentRecord" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "subjectHash" TEXT NOT NULL,
    "purpose" "ConsentPurpose" NOT NULL,
    "action" "ConsentAction" NOT NULL,
    "consentTextId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "accountDeletedAt" TIMESTAMP(3),

    CONSTRAINT "ConsentRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AiSuggestRun_userId_startedAt_idx" ON "AiSuggestRun"("userId", "startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ConsentText_purpose_version_key" ON "ConsentText"("purpose", "version");

-- CreateIndex
CREATE INDEX "ConsentRecord_userId_purpose_recordedAt_idx" ON "ConsentRecord"("userId", "purpose", "recordedAt");

-- CreateIndex
CREATE INDEX "ConsentRecord_accountDeletedAt_idx" ON "ConsentRecord"("accountDeletedAt");

-- CreateIndex
CREATE INDEX "AiSuggestRun_importBatchId_idx" ON "AiSuggestRun"("importBatchId");

-- CreateIndex
CREATE INDEX "ConsentRecord_consentTextId_idx" ON "ConsentRecord"("consentTextId");

-- AddForeignKey
ALTER TABLE "AiSuggestRun" ADD CONSTRAINT "AiSuggestRun_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiSuggestRun" ADD CONSTRAINT "AiSuggestRun_importBatchId_fkey" FOREIGN KEY ("importBatchId") REFERENCES "ImportBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsentRecord" ADD CONSTRAINT "ConsentRecord_consentTextId_fkey" FOREIGN KEY ("consentTextId") REFERENCES "ConsentText"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- RLS and Data API grants, guarded like every other block: a no-op on
-- databases without the Supabase `auth` schema (local Docker and CI).
--
-- All three tables are written only by server-side Prisma, which bypasses RLS
-- and grants (ADR-002), so the Data API gets no writes at all, matching
-- 20261012090000_restrict_data_api_writes.
--   AiSuggestRun:  a user may read their own runs.
--   ConsentRecord: a user may read their own records. Proof of consent that
--                  its subject could edit would prove nothing, so no writes.
--   ConsentText:   anyone may read it. It is the wording every user is shown,
--                  public in the repo, and holds nothing about anyone.
-- Rollback: DROP TABLE "ConsentRecord", "ConsentText", "AiSuggestRun";
-- DROP TYPE "ConsentAction", "ConsentPurpose", "AiSuggestStatus";
-- ALTER TABLE "Transaction" DROP COLUMN "aiNoFitAt".
DO $outer$
DECLARE
  target text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'auth') THEN
    EXECUTE $body$ALTER TABLE public."AiSuggestRun" ENABLE ROW LEVEL SECURITY$body$;
    EXECUTE $body$ALTER TABLE public."ConsentRecord" ENABLE ROW LEVEL SECURITY$body$;
    EXECUTE $body$ALTER TABLE public."ConsentText" ENABLE ROW LEVEL SECURITY$body$;
    FOREACH target IN ARRAY ARRAY['AiSuggestRun', 'ConsentRecord', 'ConsentText'] LOOP
      EXECUTE format(
        'REVOKE INSERT, UPDATE, DELETE ON public.%I FROM anon, authenticated',
        target
      );
    END LOOP;

    EXECUTE $body$DROP POLICY IF EXISTS "anyone_reads_consent_texts" ON public."ConsentText"$body$;
    EXECUTE $body$
      CREATE POLICY "anyone_reads_consent_texts" ON public."ConsentText"
        FOR SELECT
        TO anon, authenticated
        USING (true)
    $body$;

    EXECUTE $body$DROP POLICY IF EXISTS "users_read_own_ai_suggest_runs" ON public."AiSuggestRun"$body$;
    EXECUTE $body$
      CREATE POLICY "users_read_own_ai_suggest_runs" ON public."AiSuggestRun"
        FOR SELECT
        TO authenticated
        USING ((SELECT auth.uid()) = "userId")
    $body$;

    EXECUTE $body$DROP POLICY IF EXISTS "users_read_own_consent_records" ON public."ConsentRecord"$body$;
    EXECUTE $body$
      CREATE POLICY "users_read_own_consent_records" ON public."ConsentRecord"
        FOR SELECT
        TO authenticated
        USING ((SELECT auth.uid()) = "userId")
    $body$;
  END IF;
END
$outer$;
