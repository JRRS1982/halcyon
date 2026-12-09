-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN     "isCategorySuggestedByAi" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "UserSettings" ADD COLUMN     "aiCategorySuggestionsEnabled" BOOLEAN NOT NULL DEFAULT false;
