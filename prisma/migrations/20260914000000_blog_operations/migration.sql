ALTER TABLE `BlogPost` ADD COLUMN `version` INTEGER NOT NULL DEFAULT 0;
CREATE TABLE `BlogCreateOperation` (
  `authorId` VARCHAR(191) NOT NULL,
  `requestId` VARCHAR(36) NOT NULL,
  `payloadHash` VARCHAR(64) NOT NULL,
  `response` JSON NOT NULL,
  PRIMARY KEY (`authorId`, `requestId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
