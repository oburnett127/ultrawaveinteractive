-- AlterTable
ALTER TABLE `SquareWebhookEvent` ADD COLUMN `billingScope` VARCHAR(100) NULL,
    ADD COLUMN `occurredAt` DATETIME(3) NULL,
    ADD COLUMN `squareInvoiceId` VARCHAR(128) NULL;

-- CreateTable
CREATE TABLE `SquareBillingCustomer` (
    `id` VARCHAR(36) NOT NULL,
    `customerId` INTEGER NOT NULL,
    `scope` VARCHAR(100) NOT NULL,
    `squareCustomerId` VARCHAR(128) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `SquareBillingCustomer_customerId_idx`(`customerId`),
    UNIQUE INDEX `SquareBillingCustomer_scope_squareCustomerId_key`(`scope`, `squareCustomerId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `ServiceBillingAgreement` (
    `id` VARCHAR(36) NOT NULL,
    `customerMappingId` VARCHAR(36) NOT NULL,
    `squareLocationId` VARCHAR(128) NOT NULL,
    `internalAgreementReference` VARCHAR(64) NOT NULL,
    `serviceName` VARCHAR(191) NOT NULL,
    `serviceDescription` TEXT NULL,
    `monthlyAmountCents` BIGINT NOT NULL,
    `currency` VARCHAR(3) NOT NULL,
    `billingFrequency` VARCHAR(16) NOT NULL DEFAULT 'MONTHLY',
    `billingStartDate` VARCHAR(10) NOT NULL,
    `expectationTimezone` VARCHAR(64) NOT NULL,
    `expectedInvoiceBy` VARCHAR(10) NOT NULL,
    `locallyRecordedStatus` VARCHAR(16) NOT NULL DEFAULT 'ACTIVE',
    `manuallyEndedAt` DATETIME(3) NULL,
    `manuallyEndedReason` TEXT NULL,
    `recordedBy` INTEGER NOT NULL,
    `endedBy` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `ServiceBillingAgreement_internalAgreementReference_key`(`internalAgreementReference`),
    INDEX `ServiceBillingAgreement_customerMappingId_locallyRecordedSta_idx`(`customerMappingId`, `locallyRecordedStatus`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `ServiceInvoice` (
    `id` VARCHAR(36) NOT NULL,
    `scope` VARCHAR(100) NOT NULL,
    `squareInvoiceId` VARCHAR(128) NOT NULL,
    `billingAgreementId` VARCHAR(36) NULL,
    `associationMethod` VARCHAR(16) NULL,
    `associatedBy` INTEGER NULL,
    `squareCustomerId` VARCHAR(128) NULL,
    `squareLocationId` VARCHAR(128) NULL,
    `squareOrderId` VARCHAR(128) NULL,
    `squareInvoiceNumber` VARCHAR(191) NULL,
    `agreementReferences` JSON NULL,
    `squareInvoiceVersion` INTEGER NULL,
    `squareInvoiceStatus` VARCHAR(32) NULL,
    `currency` VARCHAR(3) NULL,
    `totalAmountCents` BIGINT NULL,
    `completedAmountCents` BIGINT NULL,
    `outstandingAmountCents` BIGINT NULL,
    `invoiceDate` DATETIME(3) NULL,
    `invoiceTimezone` VARCHAR(64) NULL,
    `reviewReason` VARCHAR(191) NULL,
    `lastSyncedAt` DATETIME(3) NULL,
    `lastSyncError` VARCHAR(64) NULL,
    `leaseToken` VARCHAR(36) NULL,
    `leaseUntil` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `ServiceInvoice_billingAgreementId_invoiceDate_idx`(`billingAgreementId`, `invoiceDate`),
    INDEX `ServiceInvoice_scope_squareLocationId_lastSyncedAt_idx`(`scope`, `squareLocationId`, `lastSyncedAt`),
    INDEX `ServiceInvoice_scope_reviewReason_idx`(`scope`, `reviewReason`),
    UNIQUE INDEX `ServiceInvoice_scope_squareInvoiceId_key`(`scope`, `squareInvoiceId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `ServiceInvoiceRequest` (
    `id` VARCHAR(36) NOT NULL,
    `serviceInvoiceId` VARCHAR(36) NOT NULL,
    `squareRequestId` VARCHAR(128) NOT NULL,
    `requestType` VARCHAR(32) NULL,
    `dueDate` VARCHAR(10) NULL,
    `amountCents` BIGINT NULL,
    `completedAmountCents` BIGINT NULL,
    `currency` VARCHAR(3) NULL,

    INDEX `ServiceInvoiceRequest_dueDate_idx`(`dueDate`),
    UNIQUE INDEX `ServiceInvoiceRequest_serviceInvoiceId_squareRequestId_key`(`serviceInvoiceId`, `squareRequestId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `ServiceInvoicePayment` (
    `id` VARCHAR(36) NOT NULL,
    `serviceInvoiceId` VARCHAR(36) NOT NULL,
    `scope` VARCHAR(100) NOT NULL,
    `squarePaymentId` VARCHAR(128) NOT NULL,
    `amountCents` BIGINT NOT NULL,
    `refundedAmountCents` BIGINT NOT NULL,
    `currency` VARCHAR(3) NOT NULL,
    `paymentStatus` VARCHAR(32) NOT NULL,
    `paymentMethodType` VARCHAR(32) NULL,
    `paidAt` DATETIME(3) NULL,
    `squareUpdatedAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `ServiceInvoicePayment_serviceInvoiceId_paymentStatus_idx`(`serviceInvoiceId`, `paymentStatus`),
    UNIQUE INDEX `ServiceInvoicePayment_scope_squarePaymentId_key`(`scope`, `squarePaymentId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `ServiceBillingSync` (
    `id` VARCHAR(36) NOT NULL,
    `scope` VARCHAR(100) NOT NULL,
    `squareLocationId` VARCHAR(128) NOT NULL,
    `cursor` TEXT NULL,
    `scanStartedAt` DATETIME(3) NULL,
    `lastCompletedAt` DATETIME(3) NULL,
    `nextRunAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `leaseToken` VARCHAR(36) NULL,
    `leaseUntil` DATETIME(3) NULL,
    `tries` INTEGER NOT NULL DEFAULT 0,
    `lastError` VARCHAR(64) NULL,

    INDEX `ServiceBillingSync_nextRunAt_idx`(`nextRunAt`),
    UNIQUE INDEX `ServiceBillingSync_scope_squareLocationId_key`(`scope`, `squareLocationId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateIndex
CREATE INDEX `SquareWebhookEvent_billingScope_state_nextRunAt_idx` ON `SquareWebhookEvent`(`billingScope`, `state`, `nextRunAt`);

-- CreateIndex
CREATE INDEX `SquareWebhookEvent_billingScope_squareInvoiceId_idx` ON `SquareWebhookEvent`(`billingScope`, `squareInvoiceId`);

-- AddForeignKey
ALTER TABLE `SquareBillingCustomer` ADD CONSTRAINT `SquareBillingCustomer_customerId_fkey` FOREIGN KEY (`customerId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ServiceBillingAgreement` ADD CONSTRAINT `ServiceBillingAgreement_customerMappingId_fkey` FOREIGN KEY (`customerMappingId`) REFERENCES `SquareBillingCustomer`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ServiceInvoice` ADD CONSTRAINT `ServiceInvoice_billingAgreementId_fkey` FOREIGN KEY (`billingAgreementId`) REFERENCES `ServiceBillingAgreement`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ServiceInvoiceRequest` ADD CONSTRAINT `ServiceInvoiceRequest_serviceInvoiceId_fkey` FOREIGN KEY (`serviceInvoiceId`) REFERENCES `ServiceInvoice`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ServiceInvoicePayment` ADD CONSTRAINT `ServiceInvoicePayment_serviceInvoiceId_fkey` FOREIGN KEY (`serviceInvoiceId`) REFERENCES `ServiceInvoice`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

