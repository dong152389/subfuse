-- AlterTable
ALTER TABLE "LocalAdmin" ADD COLUMN "isAdmin" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "LocalAdmin" ADD COLUMN "sessionVersion" INTEGER NOT NULL DEFAULT 0;

-- Backfill primary administrator (earliest created LocalAdmin)
UPDATE "LocalAdmin"
SET "isAdmin" = true
WHERE "id" = (
  SELECT "id"
  FROM "LocalAdmin"
  ORDER BY "createdAt" ASC
  LIMIT 1
);
