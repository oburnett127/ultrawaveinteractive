const prisma = require('../lib/prisma.cjs');
const { getAuthSession } = require('../lib/authSession.cjs');
const { matchesCredential } = require('../lib/credential.cjs');
const logger = require('../lib/logger.cjs');
async function getUserFromToken(req) {
  const session = await getAuthSession(req.cookies?.token);
  if (!session) return null;
  const user = await prisma.user.findUnique({where:{id:session.userId},select:{id:true,email:true,isAdmin:true,isActive:true,passwordHash:true}});
  if (!matchesCredential(session, user)) return null;
  const { passwordHash, ...identity } = user;
  return identity;
}
async function requireAuth(req,res,next) {
  res.setHeader('Cache-Control', 'private, no-store');
  try {
    const user = await getUserFromToken(req);
    if (!user) return res.status(401).json({ok:false,error:'Not authenticated.'});
    req.auth = {userId:user.id,email:user.email,isAdmin:user.isAdmin,isActive:user.isActive};
    return next();
  } catch {
    logger.error('Authentication store unavailable');
    return res.status(503).json({ok:false,error:'Authentication service temporarily unavailable.'});
  }
}
module.exports = { requireAuth, getUserFromToken };
