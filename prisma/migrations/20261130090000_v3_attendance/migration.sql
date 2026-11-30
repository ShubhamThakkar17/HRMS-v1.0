-- CreateEnum
CREATE TYPE "PunchReview" AS ENUM ('NONE', 'PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "SiteKind" AS ENUM ('HEAD_OFFICE', 'BRANCH', 'PLANT', 'CLIENT');

-- CreateEnum
CREATE TYPE "PenaltyTrigger" AS ENUM ('LATE', 'EARLY_LEAVE', 'MISSING_PUNCH', 'SHORTFALL', 'ABSENT');

-- AlterEnum
ALTER TYPE "ConsentKind" ADD VALUE 'TRACKING';

-- AlterEnum (rename in place so existing rows keep their meaning)
ALTER TYPE "GeoRule" RENAME VALUE 'ASSIGNED_OFFICE' TO 'ASSIGNED_SITES';
ALTER TABLE "Employee" ALTER COLUMN "geoRule" SET DEFAULT 'ASSIGNED_SITES';

-- AlterTable
ALTER TABLE "AttendanceDay" ADD COLUMN     "earlyLeave" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "earlyMin" INTEGER,
ADD COLUMN     "late" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "lateMin" INTEGER,
ADD COLUMN     "missingPunch" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "shortfall" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Employee" ADD COLUMN     "fieldStaff" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "shiftPolicyId" TEXT,
ALTER COLUMN "geoRule" SET DEFAULT 'ASSIGNED_SITES';

-- AlterTable
ALTER TABLE "Office" ADD COLUMN     "active" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "address" TEXT,
ADD COLUMN     "kind" "SiteKind" NOT NULL DEFAULT 'HEAD_OFFICE',
ALTER COLUMN "radiusM" SET DEFAULT 100;

-- AlterTable
ALTER TABLE "Punch" ADD COLUMN     "inside" BOOLEAN,
ADD COLUMN     "review" "PunchReview" NOT NULL DEFAULT 'NONE',
ADD COLUMN     "reviewNote" TEXT,
ADD COLUMN     "reviewReason" TEXT,
ADD COLUMN     "reviewedAt" TIMESTAMPTZ,
ADD COLUMN     "reviewerId" TEXT,
ADD COLUMN     "spoofSignals" TEXT[] DEFAULT ARRAY[]::TEXT[];


-- CreateTable
CREATE TABLE "EmployeeSite" (
    "employeeId" TEXT NOT NULL,
    "officeId" TEXT NOT NULL,

    CONSTRAINT "EmployeeSite_pkey" PRIMARY KEY ("employeeId","officeId")
);

-- CreateTable
CREATE TABLE "ShiftPolicy" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "start" TEXT NOT NULL DEFAULT '09:30',
    "end" TEXT NOT NULL DEFAULT '18:30',
    "graceMin" INTEGER NOT NULL DEFAULT 15,
    "earlyGraceMin" INTEGER NOT NULL DEFAULT 15,
    "fullDayHours" DOUBLE PRECISION NOT NULL DEFAULT 8,
    "halfDayHours" DOUBLE PRECISION NOT NULL DEFAULT 4.5,
    "weeklyOff" INTEGER[] DEFAULT ARRAY[0, 6]::INTEGER[],
    "isDefault" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "ShiftPolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PenaltyRule" (
    "id" TEXT NOT NULL,
    "policyId" TEXT NOT NULL,
    "trigger" "PenaltyTrigger" NOT NULL,
    "threshold" INTEGER NOT NULL DEFAULT 3,
    "deductDays" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
    "leaveTypeCode" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "PenaltyRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AttendancePenalty" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "ruleId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "occurrences" INTEGER NOT NULL,
    "days" DOUBLE PRECISION NOT NULL,
    "fromLeaveDays" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "lopDays" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "leaveTypeCode" TEXT,
    "computedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AttendancePenalty_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LocationPing" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "at" TIMESTAMPTZ NOT NULL,
    "businessDate" DATE NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "accuracyM" INTEGER NOT NULL,
    "speedMps" DOUBLE PRECISION,
    "battery" INTEGER,
    "charging" BOOLEAN,
    "spoofSignals" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LocationPing_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ShiftPolicy_name_key" ON "ShiftPolicy"("name");

-- CreateIndex
CREATE INDEX "AttendancePenalty_month_idx" ON "AttendancePenalty"("month");

-- CreateIndex
CREATE UNIQUE INDEX "AttendancePenalty_employeeId_ruleId_month_key" ON "AttendancePenalty"("employeeId", "ruleId", "month");

-- CreateIndex
CREATE INDEX "LocationPing_employeeId_at_idx" ON "LocationPing"("employeeId", "at");

-- CreateIndex
CREATE INDEX "LocationPing_businessDate_idx" ON "LocationPing"("businessDate");

-- AddForeignKey
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_shiftPolicyId_fkey" FOREIGN KEY ("shiftPolicyId") REFERENCES "ShiftPolicy"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeSite" ADD CONSTRAINT "EmployeeSite_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeSite" ADD CONSTRAINT "EmployeeSite_officeId_fkey" FOREIGN KEY ("officeId") REFERENCES "Office"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PenaltyRule" ADD CONSTRAINT "PenaltyRule_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "ShiftPolicy"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendancePenalty" ADD CONSTRAINT "AttendancePenalty_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendancePenalty" ADD CONSTRAINT "AttendancePenalty_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "PenaltyRule"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LocationPing" ADD CONSTRAINT "LocationPing_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Punch" ADD CONSTRAINT "Punch_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Data: carry the old default shift into the new policy table (grace = lateAfter - start).
INSERT INTO "ShiftPolicy" ("id", "name", "start", "end", "graceMin", "earlyGraceMin", "fullDayHours", "halfDayHours", "isDefault")
SELECT "id", 'General shift', "start", "end",
       GREATEST(0, (split_part("lateAfter", ':', 1)::int * 60 + split_part("lateAfter", ':', 2)::int)
                 - (split_part("start", ':', 1)::int * 60 + split_part("start", ':', 2)::int)),
       15, 8, "shortDayHours", true
FROM "Shift" WHERE "isDefault" = true
LIMIT 1;

-- Data: everyone is assigned to their current office as a work site.
INSERT INTO "EmployeeSite" ("employeeId", "officeId")
SELECT "id", "officeId" FROM "Employee" WHERE "officeId" IS NOT NULL
ON CONFLICT DO NOTHING;

-- DropTable (its data now lives in ShiftPolicy)
DROP TABLE "Shift";
