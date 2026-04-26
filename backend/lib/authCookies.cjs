//new version
function getCookieOptions(maxAgeMs) {
  const isProd = process.env.NODE_ENV === "production";

  return {
    httpOnly: true,
    secure: true,
    sameSite: process.env.NODE_ENV === "production" ? "lax" : "none",
    path: "/",
    maxAge: maxAgeMs,
  };
}

function setPreAuthCookie(res, sid) {
  res.cookie("otp_session", sid, getCookieOptions(10 * 60 * 1000));
}

function clearPreAuthCookie(res) {
  res.clearCookie("otp_session", {
    httpOnly: true,
    secure: true,
    sameSite: process.env.NODE_ENV === "production" ? "lax" : "none",
    path: "/",
  });
}

function setAuthCookie(res, sid) {
  res.cookie("otp_session", sid, getCookieOptions(7 * 24 * 60 * 60 * 1000));
}

function clearAuthCookie(res) {
  res.clearCookie("otp_session", {
    httpOnly: true,
    secure: true,
    sameSite: process.env.NODE_ENV === "production" ? "lax" : "none",
    path: "/",
  });
}

module.exports = {
  setPreAuthCookie,
  clearPreAuthCookie,
  setAuthCookie,
  clearAuthCookie,
};