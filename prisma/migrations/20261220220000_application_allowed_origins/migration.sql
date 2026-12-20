-- AlterTable
ALTER TABLE "applications" ADD COLUMN     "allowedOrigins" TEXT[] DEFAULT ARRAY[]::TEXT[];

