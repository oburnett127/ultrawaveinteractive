-- Expand only; historical lead contents and all payment/auth tables are preserved.
ALTER TABLE `Lead` MODIFY `projectDetails` TEXT NULL,
  ADD COLUMN `conversationId` VARCHAR(36) NULL,
  ADD COLUMN `requestId` VARCHAR(36) NULL,
  ADD COLUMN `payloadHash` VARCHAR(64) NULL,
  ADD UNIQUE INDEX `Lead_conversationId_key` (`conversationId`),
  ADD UNIQUE INDEX `Lead_requestId_key` (`requestId`);
CREATE TABLE `SalesConversation` (
  `id` VARCHAR(36) NOT NULL, `state` JSON NOT NULL, `revision` INTEGER NOT NULL DEFAULT 0,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `SalesOperation` (
  `conversationId` VARCHAR(36) NOT NULL, `requestId` VARCHAR(36) NOT NULL,
  `payloadHash` VARCHAR(64) NOT NULL, `response` JSON NOT NULL,
  PRIMARY KEY (`conversationId`, `requestId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `CaptureNotification` (
  `id` VARCHAR(100) NOT NULL, `payloadHash` VARCHAR(64) NOT NULL, `payload` JSON NOT NULL,
  `state` VARCHAR(16) NOT NULL DEFAULT 'PENDING', `firstSendAt` DATETIME(3) NULL,
  `leaseToken` VARCHAR(36) NULL, `leaseUntil` DATETIME(3) NULL, `providerId` VARCHAR(191) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `Lead` ADD CONSTRAINT `Lead_conversationId_fkey` FOREIGN KEY (`conversationId`) REFERENCES `SalesConversation`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `SalesOperation` ADD CONSTRAINT `SalesOperation_conversationId_fkey` FOREIGN KEY (`conversationId`) REFERENCES `SalesConversation`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
