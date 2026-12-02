const express = require('express');
const { supabase, unwrap } = require('../supabase');
const { toCents, fromCents, fromAmount } = require('../money');
const { requireAuth, requireRole } = require('../middleware/auth');
const { transactionsFor } = require('../data');

const router = express.Router();
router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const user = unwrap(await supabase.from('profiles').select('wallet').eq('id', req.user.id).single());
    const transactions = await transactionsFor(req.user.id, 100);
    res.json({ balance: fromAmount(user.wallet), transactions });
  } catch (error) { next(error); }
});

router.post('/demo-deposit', requireRole('creator'), async (req, res, next) => {
  if (process.env.NODE_ENV === 'production' || process.env.ALLOW_DEMO_PAYMENTS !== 'true') {
    return res.status(403).json({ error: 'Demo deposits are disabled. Connect a verified payment provider for real checkout.' });
  }
  const amount = toCents(req.body?.amount);
  const method = String(req.body?.method || 'Demo checkout').slice(0, 40);
  if (!Number.isSafeInteger(amount) || amount < 100 || amount > 1000000) return res.status(400).json({ error: 'Enter an amount between $1 and $10,000.' });
  try {
    unwrap(await supabase.rpc('add_demo_deposit', {
      p_user_id: req.user.id,
      p_amount: fromCents(amount),
      p_note: `DEMO ONLY · ${method} · simulated`
    }));
    res.json({ message: 'Demo funds added. No real payment was processed.' });
  } catch (error) { next(error); }
});

router.post('/payout-request', requireRole('clipper'), async (req, res, next) => {
  const amount = toCents(req.body?.amount);
  const method = String(req.body?.method || '').trim().slice(0, 40);
  const destination = String(req.body?.destination || '').trim().slice(0, 120);
  if (!Number.isSafeInteger(amount) || amount < 100) return res.status(400).json({ error: 'Minimum payout request is $1.00.' });
  if (!method || destination.length < 3) return res.status(400).json({ error: 'Enter a payout method and destination.' });
  try {
    unwrap(await supabase.rpc('request_payout', {
      p_user_id: req.user.id,
      p_amount: fromCents(amount),
      p_note: `${method} → ${destination}`
    }));
    res.json({ message: 'Payout request submitted for admin review.' });
  } catch (error) {
    if (error.message.includes('INSUFFICIENT_BALANCE')) {
      return res.status(400).json({ error: 'The requested amount is greater than your available balance.' });
    }
    next(error);
  }
});

module.exports = router;
