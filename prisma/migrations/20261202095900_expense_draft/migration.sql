-- New expense status for trip-report items that are not submitted yet (own migration: Postgres cannot use a
-- newly added enum value in the same transaction).
ALTER TYPE "ExpenseStatus" ADD VALUE 'DRAFT';
