-- Additive correction; preserve the original payment-integrity migration.
ALTER TABLE `PaymentAttempt`
  ADD COLUMN `reconciliationDeadline` DATETIME(3) NULL,
  ADD COLUMN `createCalls` INTEGER NOT NULL DEFAULT 0;

-- Previously submitted attempts must never be classified as a first dispatch.
UPDATE `PaymentAttempt` SET `createCalls` = 1 WHERE `submittedAt` IS NOT NULL;
-- Old tries counted claims; begin the corrected failure budget at zero.
UPDATE `PaymentAttempt` SET `tries` = 0;
UPDATE `SquareWebhookEvent` SET `tries` = 0;
UPDATE `PaymentReceipt` SET `tries` = 0;

CREATE TABLE `PaymentAttemptRecovery` (
  `id` VARCHAR(36) NOT NULL,
  `attemptId` VARCHAR(36) NOT NULL,
  `operatorId` INTEGER NOT NULL,
  `action` VARCHAR(24) NOT NULL,
  `squarePaymentId` VARCHAR(191) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  INDEX `PaymentAttemptRecovery_attemptId_createdAt_idx` (`attemptId`, `createdAt`),
  CONSTRAINT `PaymentAttemptRecovery_attemptId_fkey` FOREIGN KEY (`attemptId`) REFERENCES `PaymentAttempt` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
