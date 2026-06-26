-- CreateIndex
CREATE INDEX `Payment_userId_createdAt_idx` ON `Payment`(`userId`, `createdAt`);

-- CreateIndex
CREATE INDEX `User_createdAt_idx` ON `User`(`createdAt`);
