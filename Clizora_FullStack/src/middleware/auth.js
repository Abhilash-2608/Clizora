const { createAuthClient, supabase, unwrap } = require('../supabase');
const { fromAmount } = require('../money');

const COOKIE_NAME = 'clizora_token';
const REFRESH_COOKIE_NAME = 'clizora_refresh';
const cookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax',
  path: '/',
  maxAge: 7 * 24 * 60 * 60 * 1000
});

function signIn(res, session) {
  res.cookie(COOKIE_NAME, session.access_token, {
    ...cookieOptions(),
    maxAge: session.expires_in * 1000
  });
  res.cookie(REFRESH_COOKIE_NAME, session.refresh_token, cookieOptions());
}

function clearAuthCookies(res) {
  res.clearCookie(COOKIE_NAME, { ...cookieOptions(), maxAge: undefined });
  res.clearCookie(REFRESH_COOKIE_NAME, { ...cookieOptions(), maxAge: undefined });
}

async function requireAuth(req, res, next) {
  try {
    let token = req.cookies[COOKIE_NAME];
    if (!token) return res.status(401).json({ error: 'Please log in to continue.' });

    const auth = createAuthClient();
    let result = await auth.auth.getUser(token);
    if (result.error) {
      if (![400, 401].includes(result.error.status)) throw result.error;
      const refreshToken = req.cookies[REFRESH_COOKIE_NAME];
      if (!refreshToken) return res.status(401).json({ error: 'Your session has expired. Please log in again.' });
      const refreshed = await auth.auth.refreshSession({ refresh_token: refreshToken });
      if (refreshed.error && ![400, 401].includes(refreshed.error.status)) throw refreshed.error;
      if (refreshed.error || !refreshed.data.session || !refreshed.data.user) {
        clearAuthCookies(res);
        return res.status(401).json({ error: 'Your session has expired. Please log in again.' });
      }
      signIn(res, refreshed.data.session);
      token = refreshed.data.session.access_token;
      result = { data: { user: refreshed.data.user }, error: null };
    }

    const profile = unwrap(await supabase.from('profiles').select('*').eq('id', result.data.user.id).maybeSingle());
    if (!profile) {
      clearAuthCookies(res);
      return res.status(401).json({ error: 'Account profile not found. Please log in again.' });
    }
    if (profile.banned) return res.status(403).json({ error: 'This account is suspended.' });
    req.user = profile;
    req.authToken = token;
    next();
  } catch (error) {
    next(error);
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'You do not have permission to perform this action.' });
    }
    next();
  };
}

function publicUser(user) {
  return {
    id: user.id,
    role: user.role,
    name: user.name,
    email: user.email,
    age: user.age,
    handle: user.handle,
    wallet: fromAmount(user.wallet),
    banned: Boolean(user.banned),
    createdAt: user.created_at
  };
}

module.exports = {
  COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  cookieOptions,
  clearAuthCookies,
  signIn,
  requireAuth,
  requireRole,
  publicUser
};
