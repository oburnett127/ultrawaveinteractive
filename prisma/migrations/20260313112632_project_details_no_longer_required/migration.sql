-- DropIndex
DROP INDEX `BlogPost_slug_idx` ON `BlogPost`;

-- AlterTable
ALTER TABLE `Lead` MODIFY `phone` VARCHAR(191) NULL,
    MODIFY `projectDetails` VARCHAR(191) NULL;
