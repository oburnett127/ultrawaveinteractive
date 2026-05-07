/*
  Warnings:

  - You are about to drop the column `otpCode` on the `User` table. All the data in the column will be lost.
  - You are about to drop the column `otpExpiresAt` on the `User` table. All the data in the column will be lost.
  - You are about to drop the column `otpVerified` on the `User` table. All the data in the column will be lost.
  - You are about to drop the `OtpToken` table. If the table is not empty, all the data it contains will be lost.

*/
-- DropIndex
DROP INDEX `User_otpVerified_idx` ON `User`;

-- AlterTable
ALTER TABLE `Payment` ADD COLUMN `cardBrand` VARCHAR(191) NULL,
    ADD COLUMN `cardLast4` VARCHAR(191) NULL,
    ADD COLUMN `receiptSent` BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE `User` DROP COLUMN `otpCode`,
    DROP COLUMN `otpExpiresAt`,
    DROP COLUMN `otpVerified`;

-- DropTable
DROP TABLE `OtpToken`;
