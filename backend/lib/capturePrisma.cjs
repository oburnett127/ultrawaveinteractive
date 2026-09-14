const {PrismaClient} = require('@prisma/client');
// Capture errors may contain customer text in Prisma diagnostics. These routes
// emit only bounded category messages; never subscribe to raw query/error logs.
module.exports = new PrismaClient({log:[]});
