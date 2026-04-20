//new version
function getCookieOptions(maxAgeMs) {
  const isProd = process.env.NODE_ENV === "production";

  return {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
    maxAge: maxAgeMs,
  };
}

function setPreAuthCookie(res, sid) {
  res.cookie("pre_auth", sid, getCookieOptions(10 * 60 * 1000));
}

function clearPreAuthCookie(res) {
  res.clearCookie("pre_auth", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
  });
}

function setAuthCookie(res, sid) {
  res.cookie("auth_sid", sid, getCookieOptions(7 * 24 * 60 * 60 * 1000));
}

function clearAuthCookie(res) {
  res.clearCookie("auth_sid", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
  });
}

module.exports = {
  setPreAuthCookie,
  clearPreAuthCookie,
  setAuthCookie,
  clearAuthCookie,
};