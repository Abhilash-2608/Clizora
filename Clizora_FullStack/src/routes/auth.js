const express = require('express');
const { createAuthClient, supabase, unwrap } = require('../supabase');
const { clearAuthCookies, signIn, publicUser } = require('../middleware/auth');

const router = express.Router();
const validEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const validProfile = (value) => {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && /(^|\.)(youtube\.com|youtu\.be|instagram\.com|tiktok\.com)$/i.test(url.hostname);
  } catch { return false; }
};

router.post('/register', async (req, res, next) => {
  try {
    const { role, name, email, age, handle, password } = req.body || {};
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const cleanName = String(name || '').trim();
    const numericAge = Number(age);
    const cleanHandle = String(handle || '').trim();
    if (!['creator', 'clipper'].includes(role)) return res.status(400).json({ error: 'Choose creator or clipper as your account type.' });
    if (cleanName.length < 2 || cleanName.length > 80) return res.status(400).json({ error: 'Enter a name between 2 and 80 characters.' });
    if (!validEmail(normalizedEmail)) return res.status(400).json({ error: 'Enter a valid email address.' });
    if (!Number.isInteger(numericAge) || numericAge < 13 || numericAge > 100) return res.status(400).json({ error: 'Enter a valid age.' });
    if (!validProfile(cleanHandle)) return res.status(400).json({ error: 'Enter a YouTube, Instagram, or TikTok profile URL.' });
    if (String(password || '').length < 8) return res.status(400).json({ error: 'Password must contain at least 8 characters.' });

    const { error } = await createAuthClient().auth.signUp({
      email: normalizedEmail,
      password,
      options: {
        data: { role, name: cleanName, age: numericAge, handle: cleanHandle }
      }
    });
    if (error) {
      if (error.code === 'user_already_exists') {
        return res.status(409).json({ error: 'That email is already registered.' });
      }
      if ([400, 422].includes(error.status)) return res.status(400).json({ error: 'Unable to create the account. Check your details and try again.' });
      if (error.status === 429) return res.status(429).json({ error: 'Too many registration attempts. Please wait before trying again.' });
      return next(error);
    }
    res.json({ message: 'Verification code sent. It expires according to your Supabase Auth settings.' });
  } catch (error) { next(error); }
});

router.post('/verify-otp', async (req, res, next) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const code = String(req.body?.code || '').trim();
    if (!validEmail(email) || !code) return res.status(400).json({ error: 'Enter the email address and verification code.' });
    const { data, error } = await createAuthClient().auth.verifyOtp({
      email,
      token: code,
      type: 'email'
    });
    if (error && [400, 401, 403].includes(error.status)) {
      return res.status(400).json({ error: 'The verification code is invalid or expired. Please request a new one.' });
    }
    if (error?.status === 429) return res.status(429).json({ error: 'Too many verification attempts. Please wait before trying again.' });
    if (error) return next(error);
    if (!data.session || !data.user) return res.status(400).json({ error: 'Email verification did not create a session. Please try logging in.' });
    const profile = unwrap(await supabase.from('profiles').select('*').eq('id', data.user.id).single());
    if (profile.banned) return res.status(403).json({ error: 'This account is suspended.' });
    signIn(res, data.session);
    res.status(201).json({ user: publicUser(profile) });
  } catch (error) { next(error); }
});

router.post('/login', async (req, res, next) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const { data, error } = await createAuthClient().auth.signInWithPassword({ email, password });
    if (error && [400, 401, 403].includes(error.status)) {
      return res.status(401).json({ error: 'Email or password is incorrect, or your email is not verified.' });
    }
    if (error?.status === 429) return res.status(429).json({ error: 'Too many login attempts. Please wait before trying again.' });
    if (error) return next(error);
    const profile = unwrap(await supabase.from('profiles').select('*').eq('id', data.user.id).single());
    if (profile.banned) return res.status(403).json({ error: 'This account is suspended.' });
    signIn(res, data.session);
    res.json({ user: publicUser(profile) });
  } catch (error) { next(error); }
});

router.post('/resend-verification', async (req, res, next) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!validEmail(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
    const { error } = await createAuthClient().auth.resend({ email, type: 'signup' });
    if (error?.status === 429) return res.status(429).json({ error: 'Too many resend attempts. Please wait before trying again.' });
    if (error && [400, 401, 403, 422].includes(error.status)) {
      return res.status(400).json({ error: 'Unable to resend a verification code for that email.' });
    }
    if (error) return next(error);
    res.json({ message: 'A new verification code has been sent if this email is awaiting verification.' });
  } catch (error) { next(error); }
});

router.post('/logout', (_req, res) => {
  clearAuthCookies(res);
  res.json({ message: 'Logged out.' });
});

module.exports = router;
