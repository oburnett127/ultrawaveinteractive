// const { getAuthSession } = require("../lib/authSession.cjs");

// async function requireAuth(req, res, next) {
//   try {
//     const sid = req.cookies.otp_session;

//     if (!sid) {
//       return res.status(401).json({ error: "Unauthorized" });
//     }

//     const session = await getAuthSession(sid, req);

//     if (!session) {
//       return res.status(401).json({ error: "Unauthorized" });
//     }

//     req.auth = session;
//     next();
//   } catch (err) {
//     console.error("requireAuth error:", err);
//     return res.status(500).json({ error: "Server error" });
//   }
// }

// module.exports = requireAuth;