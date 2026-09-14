const { createHash } = require('node:crypto');
class BlogConflict extends Error {}
function makeBlogWrites(prisma) {
  async function replay({ authorId, requestId, title, content }) {
    const row = await prisma.blogCreateOperation.findUnique({ where: { authorId_requestId: { authorId, requestId } } });
    if (!row) return null;
    const hash = createHash('sha256').update(JSON.stringify({ title, content })).digest('hex');
    if (row.payloadHash !== hash) throw new BlogConflict('Publication intent already used with different content.');
    return row.response;
  }
  async function create({ authorId, requestId, title, content, slug }) {
    const payloadHash = createHash('sha256').update(JSON.stringify({ title, content })).digest('hex');
    const where = { authorId_requestId: { authorId, requestId } };
    const replay = row => {
      if (row.payloadHash !== payloadHash) throw new BlogConflict('Publication intent already used with different content.');
      return row.response;
    };
    const existing = await prisma.blogCreateOperation.findUnique({ where });
    if (existing) return replay(existing);
    try {
      return await prisma.$transaction(async tx => {
        const post = await tx.blogPost.create({ data: { authorId, title, content, slug }, select: { id: true, title: true, slug: true, authorId: true, createdAt: true, version: true } });
        const response = JSON.parse(JSON.stringify(post));
        await tx.blogCreateOperation.create({ data: { authorId, requestId, payloadHash, response } });
        return response;
      });
    } catch (error) {
      if (error.code === 'P2002') {
        const row = await prisma.blogCreateOperation.findUnique({ where });
        if (row) return replay(row);
      }
      throw error;
    }
  }
  async function update(id, version, data) {
    return prisma.$transaction(async tx => {
      const result = await tx.blogPost.updateMany({ where: { id, version }, data: { ...data, version: { increment: 1 } } });
      if (result.count !== 1) throw new BlogConflict('This post changed. Reload it before saving again.');
      return tx.blogPost.findUnique({ where: { id } });
    });
  }
  return { create, update, replay };
}
module.exports = { makeBlogWrites, BlogConflict };
