require('dotenv').config();
const path = require('node:path');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const { supabase, unwrap } = require('./src/supabase');
const { requireAuth, publicUser } = require('./src/middleware/auth');

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.disable('x-powered-by');
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use('/api/auth', rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false }));

app.get('/api/health', (_req, res) => res.json({ status: 'ok', app: 'Clizora API', time: new Date().toISOString() }));
app.use('/api/auth', require('./src/routes/auth'));
app.use('/api/dashboard', require('./src/routes/dashboard'));
app.use('/api/campaigns', require('./src/routes/campaigns'));
app.use('/api/submissions', require('./src/routes/submissions'));
app.use('/api/wallet', require('./src/routes/wallet'));
app.use('/api/admin', require('./src/routes/admin'));
app.get('/api/auth/me', requireAuth, (req, res) => res.json({ user: publicUser(req.user) }));
app.use('/api', (_req, res) => res.status(404).json({ error: 'API endpoint not found.' }));

const publicDir = path.join(__dirname, 'public');
app.use(express.static(publicDir));
app.get('*', (_req, res) => res.sendFile(path.join(publicDir, 'index.html')));

app.use((error, _req, res, _next) => {
  console.error(error);
  if (res.headersSent) return;
  res.status(500).json({ error: process.env.NODE_ENV === 'production' ? 'An unexpected server error occurred.' : (error.message || 'Internal server error.') });
});

async function bootstrapAdmin() {
  const email = String(process.env.BOOTSTRAP_ADMIN_EMAIL || '').trim().toLowerCase();
  const password = String(process.env.BOOTSTRAP_ADMIN_PASSWORD || '');
  if (!email && !password) return;
  if (!email || password.length < 16) {
    throw new Error('Set both BOOTSTRAP_ADMIN_EMAIL and a BOOTSTRAP_ADMIN_PASSWORD of at least 16 characters, or remove both.');
  }

  let existingUser;
  for (let page = 1; !existingUser; page += 1) {
    const users = unwrap(await supabase.auth.admin.listUsers({ page, perPage: 1000 }));
    existingUser = users.users.find(user => user.email?.toLowerCase() === email);
    if (existingUser || users.users.length < 1000) break;
  }

  let adminUser = existingUser;
  if (!adminUser) {
    const created = unwrap(await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { role: 'clipper', name: 'Clizora Admin' }
    }));
    adminUser = created.user;
  }
  unwrap(await supabase.auth.admin.updateUserById(adminUser.id, {
    password,
    email_confirm: true
  }));
  unwrap(await supabase.from('profiles')
    .update({ role: 'admin' })
    .eq('id', adminUser.id)
    .select('id')
    .single());
  console.log(`Admin account ${email} is ready. Remove BOOTSTRAP_ADMIN_PASSWORD after first startup.`);
}

async function start() {
  const databaseCheck = await supabase.from('profiles').select('id').limit(1);
  if (databaseCheck.error) {
    throw new Error(`Supabase database is not ready: ${databaseCheck.error.message}. Apply supabase/migrations/20261119235503_create_clizora_schema.sql before starting.`);
  }
  await bootstrapAdmin();
  const server = app.listen(PORT, () => {
    console.log(`\nClizora is running at http://localhost:${PORT}`);
    console.log('Authentication and application data are provided by Supabase.');
  });
  const shutdown = () => server.close(() => process.exit(0));
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch(error => {
  console.error('Unable to start Clizora:', error);
  process.exitCode = 1;
});
