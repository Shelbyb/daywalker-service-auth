-- AlterTable
ALTER TABLE "licenses" ADD COLUMN "maxDevices" INTEGER,
ADD COLUMN "enforceLimits" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "license_devices" (
    "id" TEXT NOT NULL,
    "licenseId" TEXT NOT NULL,
    "deviceHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "license_devices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "license_devices_licenseId_deviceHash_key" ON "license_devices"("licenseId", "deviceHash");

-- AddForeignKey
ALTER TABLE "license_devices" ADD CONSTRAINT "license_devices_licenseId_fkey" FOREIGN KEY ("licenseId") REFERENCES "licenses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
