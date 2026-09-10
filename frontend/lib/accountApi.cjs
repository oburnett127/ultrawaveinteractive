// Same-origin /api routes use the canonical Next backend rewrite and cookies.
async function logout(fetchImpl = fetch) {
  try {
    const res = await fetchImpl('/api/auth/logout', { method: 'POST', credentials: 'include', cache: 'no-store' });
    const data = await res.json();
    if (!res.ok || data?.success !== true) throw new Error('Unconfirmed logout');
  } catch {
    throw new Error('Sign out could not be confirmed. You may still be signed in. Please try again.');
  }
}
async function currentUser(fetchImpl = fetch) {
  const res = await fetchImpl('/api/auth/me', { credentials: 'include', cache: 'no-store' });
  if (res.status === 401) return null;
  const data = await res.json();
  if (!res.ok || data?.authenticated !== true || !data.user) throw new Error('Unable to check sign-in status. Please try again.');
  return data.user;
}
module.exports = { logout, currentUser };
