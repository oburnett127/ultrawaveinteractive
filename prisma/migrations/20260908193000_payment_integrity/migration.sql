-- AlterTable
ALTER TABLE `Payment` ADD COLUMN `squareUpdatedAt` DATETIME(3) NULL;

-- CreateTable
CREATE TABLE `PaymentAttempt` (
    `id` VARCHAR(36) NOT NULL,
    `userId` INTEGER NOT NULL,
    `clientRequestId` VARCHAR(36) NOT NULL,
    `activeUserId` INTEGER NULL,
    `idempotencyKey` VARCHAR(36) NOT NULL,
    `amount` INTEGER NOT NULL,
    `currency` VARCHAR(3) NOT NULL DEFAULT 'USD',
    `state` VARCHAR(24) NOT NULL DEFAULT 'READY',
    `squarePaymentId` VARCHAR(191) NULL,
    `sourceEncrypted` TEXT NULL,
    `submittedAt` DATETIME(3) NULL,
    `leaseToken` VARCHAR(36) NULL,
    `leaseUntil` DATETIME(3) NULL,
    `nextRunAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `tries` INTEGER NOT NULL DEFAULT 0,
    `lastError` VARCHAR(64) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `PaymentAttempt_activeUserId_key`(`activeUserId`),
    UNIQUE INDEX `PaymentAttempt_idempotencyKey_key`(`idempotencyKey`),
    UNIQUE INDEX `PaymentAttempt_squarePaymentId_key`(`squarePaymentId`),
    INDEX `PaymentAttempt_state_nextRunAt_idx`(`state`, `nextRunAt`),
    UNIQUE INDEX `PaymentAttempt_userId_clientRequestId_key`(`userId`, `clientRequestId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `SquareWebhookEvent` (
    `id` VARCHAR(128) NOT NULL,
    `eventType` VARCHAR(64) NOT NULL,
    `squarePaymentId` VARCHAR(128) NOT NULL,
    `state` VARCHAR(24) NOT NULL DEFAULT 'RECEIVED',
    `leaseToken` VARCHAR(36) NULL,
    `leaseUntil` DATETIME(3) NULL,
    `nextRunAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `tries` INTEGER NOT NULL DEFAULT 0,
    `lastError` VARCHAR(64) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `SquareWebhookEvent_state_nextRunAt_idx`(`state`, `nextRunAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `PaymentReceipt` (
    `id` VARCHAR(36) NOT NULL,
    `paymentId` VARCHAR(191) NOT NULL,
    `payloadEncrypted` TEXT NOT NULL,
    `state` VARCHAR(24) NOT NULL DEFAULT 'RECEIVED',
    `providerId` VARCHAR(191) NULL,
    `firstSendAt` DATETIME(3) NULL,
    `leaseToken` VARCHAR(36) NULL,
    `leaseUntil` DATETIME(3) NULL,
    `nextRunAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `tries` INTEGER NOT NULL DEFAULT 0,
    `lastError` VARCHAR(64) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `PaymentReceipt_paymentId_key`(`paymentId`),
    INDEX `PaymentReceipt_state_nextRunAt_idx`(`state`, `nextRunAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `PaymentAttempt` ADD CONSTRAINT `PaymentAttempt_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PaymentReceipt` ADD CONSTRAINT `PaymentReceipt_paymentId_fkey` FOREIGN KEY (`paymentId`) REFERENCES `Payment`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

