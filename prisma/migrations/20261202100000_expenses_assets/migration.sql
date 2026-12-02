-- CreateEnum
CREATE TYPE "AssetStatus" AS ENUM ('IN_STOCK', 'ASSIGNED', 'IN_REPAIR', 'RETIRED');

-- CreateEnum
CREATE TYPE "AssetCondition" AS ENUM ('NEW', 'GOOD', 'FAIR', 'DAMAGED', 'LOST');

-- CreateEnum
CREATE TYPE "AssetRequestKind" AS ENUM ('NEW', 'REPLACEMENT', 'REPAIR', 'ID_CARD');

-- CreateEnum
CREATE TYPE "AssetRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'FULFILLED', 'CANCELLED');

-- AlterTable
ALTER TABLE "Employee" ADD COLUMN     "bloodGroup" TEXT,
ADD COLUMN     "emergencyPhone" TEXT,
ADD COLUMN     "photoKey" TEXT;

-- AlterTable
ALTER TABLE "ExpenseClaim" ADD COLUMN     "distanceKm" DOUBLE PRECISION,
ADD COLUMN     "needsSecond" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "policyFlags" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "reportId" TEXT,
ADD COLUMN     "secondApproverId" TEXT,
ADD COLUMN     "stage" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "ExpenseCategory" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'AMOUNT',
    "ratePerKmPaise" INTEGER,
    "maxPerClaimPaise" INTEGER,
    "maxPerMonthPaise" INTEGER,
    "receiptAbovePaise" INTEGER,
    "hardLimit" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ExpenseCategory_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "ExpenseReport" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "from" DATE NOT NULL,
    "to" DATE NOT NULL,
    "status" "ExpenseStatus" NOT NULL DEFAULT 'DRAFT',
    "stage" INTEGER NOT NULL DEFAULT 1,
    "needsSecond" BOOLEAN NOT NULL DEFAULT false,
    "totalPaise" BIGINT NOT NULL DEFAULT 0,
    "approverId" TEXT,
    "secondApproverId" TEXT,
    "paidById" TEXT,
    "comment" TEXT,
    "submittedAt" TIMESTAMPTZ,
    "decidedAt" TIMESTAMPTZ,
    "paidAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExpenseReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Asset" (
    "id" TEXT NOT NULL,
    "tag" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "serial" TEXT,
    "purchasedOn" DATE,
    "costPaise" BIGINT,
    "condition" "AssetCondition" NOT NULL DEFAULT 'NEW',
    "status" "AssetStatus" NOT NULL DEFAULT 'IN_STOCK',
    "entityId" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Asset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssetAssignment" (
    "id" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "assignedById" TEXT,
    "assignedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "conditionOut" "AssetCondition" NOT NULL,
    "acknowledgedAt" TIMESTAMPTZ,
    "ackNote" TEXT,
    "returnedAt" TIMESTAMPTZ,
    "conditionIn" "AssetCondition",
    "returnNote" TEXT,

    CONSTRAINT "AssetAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssetRequest" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "kind" "AssetRequestKind" NOT NULL,
    "category" TEXT NOT NULL,
    "assetId" TEXT,
    "reason" TEXT NOT NULL,
    "status" "AssetRequestStatus" NOT NULL DEFAULT 'PENDING',
    "deciderId" TEXT,
    "comment" TEXT,
    "decidedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AssetRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseCategory_name_key" ON "ExpenseCategory"("name");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseReport_code_key" ON "ExpenseReport"("code");

-- CreateIndex
CREATE INDEX "ExpenseReport_employeeId_status_idx" ON "ExpenseReport"("employeeId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Asset_tag_key" ON "Asset"("tag");

-- CreateIndex
CREATE INDEX "Asset_status_idx" ON "Asset"("status");

-- CreateIndex
CREATE INDEX "AssetAssignment_employeeId_idx" ON "AssetAssignment"("employeeId");

-- CreateIndex
CREATE INDEX "AssetAssignment_assetId_idx" ON "AssetAssignment"("assetId");

-- CreateIndex
CREATE UNIQUE INDEX "AssetRequest_code_key" ON "AssetRequest"("code");

-- CreateIndex
CREATE INDEX "AssetRequest_status_idx" ON "AssetRequest"("status");

-- CreateIndex
CREATE INDEX "ExpenseClaim_reportId_idx" ON "ExpenseClaim"("reportId");

-- AddForeignKey
ALTER TABLE "ExpenseClaim" ADD CONSTRAINT "ExpenseClaim_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "ExpenseReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseClaim" ADD CONSTRAINT "ExpenseClaim_secondApproverId_fkey" FOREIGN KEY ("secondApproverId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseReport" ADD CONSTRAINT "ExpenseReport_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseReport" ADD CONSTRAINT "ExpenseReport_approverId_fkey" FOREIGN KEY ("approverId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseReport" ADD CONSTRAINT "ExpenseReport_secondApproverId_fkey" FOREIGN KEY ("secondApproverId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseReport" ADD CONSTRAINT "ExpenseReport_paidById_fkey" FOREIGN KEY ("paidById") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetAssignment" ADD CONSTRAINT "AssetAssignment_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetAssignment" ADD CONSTRAINT "AssetAssignment_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetAssignment" ADD CONSTRAINT "AssetAssignment_assignedById_fkey" FOREIGN KEY ("assignedById") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetRequest" ADD CONSTRAINT "AssetRequest_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetRequest" ADD CONSTRAINT "AssetRequest_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetRequest" ADD CONSTRAINT "AssetRequest_deciderId_fkey" FOREIGN KEY ("deciderId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Data: starting expense policy (Finance can change it under Finance → Expense policy).
INSERT INTO "ExpenseCategory" ("code", "name", "kind", "ratePerKmPaise", "maxPerClaimPaise", "maxPerMonthPaise", "receiptAbovePaise", "hardLimit", "sortOrder") VALUES
  ('TW', '2-wheeler (per km)', 'DISTANCE', 400, 150000, NULL, NULL, false, 1),
  ('FW', '4-wheeler (per km)', 'DISTANCE', 900, 500000, NULL, NULL, false, 2),
  ('FUEL', 'Petrol / fuel', 'AMOUNT', NULL, 300000, 600000, 0, false, 3),
  ('PHONE', 'Phone', 'AMOUNT', NULL, 100000, 100000, 0, true, 4),
  ('FOOD', 'Food', 'AMOUNT', NULL, 50000, NULL, 30000, false, 5),
  ('TRAVEL', 'Travel (bus, train, flight, cab)', 'AMOUNT', NULL, NULL, NULL, 0, false, 6),
  ('HOTEL', 'Hotel', 'AMOUNT', NULL, 400000, NULL, 0, false, 7),
  ('CLIENT', 'Client meeting', 'AMOUNT', NULL, 300000, NULL, 0, false, 8),
  ('NET', 'Internet', 'AMOUNT', NULL, 100000, 100000, 0, true, 9),
  ('SUPPLIES', 'Supplies', 'AMOUNT', NULL, 200000, NULL, 0, false, 10),
  ('TRAINING', 'Training', 'AMOUNT', NULL, NULL, NULL, 0, false, 11),
  ('OTHER', 'Other', 'AMOUNT', NULL, 200000, NULL, 0, false, 12);
