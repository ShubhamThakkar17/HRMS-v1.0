-- AlterTable
ALTER TABLE "Employee" ADD COLUMN     "entityId" TEXT,
ADD COLUMN     "mustChangePassword" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "passwordHash" TEXT,
ADD COLUMN     "passwordSetAt" TIMESTAMPTZ;

-- CreateTable
CREATE TABLE "LegalEntity" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "shortName" TEXT NOT NULL,
    "address" TEXT,
    "state" TEXT NOT NULL DEFAULT 'Gujarat',
    "pan" TEXT,
    "tan" TEXT,
    "gstin" TEXT,
    "pfCode" TEXT,
    "esiCode" TEXT,
    "ptRegNo" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "LegalEntity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LegalEntity_code_key" ON "LegalEntity"("code");

-- CreateIndex
CREATE UNIQUE INDEX "LegalEntity_name_key" ON "LegalEntity"("name");

-- AddForeignKey
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_entityId_fkey" FOREIGN KEY ("entityId") REFERENCES "LegalEntity"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Data: the group's companies. Legal names can be corrected under Admin → Companies.
INSERT INTO "LegalEntity" ("id", "code", "name", "shortName", "state")
VALUES ('ent_st', 'ST', 'Silver Touch', 'Silver Touch', 'Gujarat'),
       ('ent_stg', 'STG', 'Silver Touch Green', 'Silver Touch Green', 'Gujarat');
UPDATE "Employee" SET "entityId" = 'ent_st' WHERE "entityId" IS NULL;
