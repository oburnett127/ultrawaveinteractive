// Host-only authority; Lax permits top-level email-link navigation.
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
  res.cookie("otp_session", sid, getCookieOptions(10 * 60 * 1000));
}

function clearPreAuthCookie(res) {
  res.clearCookie("otp_session", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
  });
}

function setAuthCookie(res, sid) {
  res.cookie("token", sid, getCookieOptions(7 * 24 * 60 * 60 * 1000));
}

function clearAuthCookie(res) {
  res.clearCookie("token", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
  });
}

// Pending registration is separate from password-authenticated OTP authority.
function setRegistrationCookie(res, id) {
  res.cookie('registration_session', id, getCookieOptions(5 * 60 * 1000));
}
function clearRegistrationCookie(res) {
  const { maxAge, ...options } = getCookieOptions(0);
  res.clearCookie('registration_session', options);
}

module.exports = {
  setRegistrationCookie,
  clearRegistrationCookie,
  setPreAuthCookie,
  clearPreAuthCookie,
  setAuthCookie,
  clearAuthCookie,
};