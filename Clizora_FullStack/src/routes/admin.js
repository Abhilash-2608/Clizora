const express = require('express');
const { supabase, unwrap } = require('../supabase');
const { fromAmount } = require('../money');
const { requireAuth, requireRole } = require('../middleware/auth');
const { CAMPAIGN_SELECT, SUBMISSION_SELECT, fetchAll, shapeCampaign, shapeSubmission } = require('../data');
const { applyEarnings } = require('../services/payoutEngine');
const { isUuid } = require('../validation');

const router = express.Router();
router.use(requireAuth, requireRole('admin'));

router.get('/overview', async (_req, res, next) => {
  try {
    const [profileRows, campaignRows, submissionRows, payoutRows] = await Promise.all([
      fetchAll(supabase.from('profiles')
        .select('id,role,name,email,age,handle,wallet,banned,created_at')
        .neq('role', 'admin')
        .order('created_at', { ascending: false })),
      fetchAll(supabase.from('campaigns')
        .select(CAMPAIGN_SELECT)
        .order('created_at', { ascending: false })),
      fetchAll(supabase.from('submissions')
        .select(SUBMISSION_SELECT)
        .order('created_at', { ascending: false })),
      fetchAll(supabase.from('transactions')
        .select('id,user_id,amount,note,created_at,user:profiles!transactions_user_id_fkey(name)')
        .eq('type', 'withdraw')
        .eq('status', 'request')
        .order('created_at', { ascending: true }))
    ]);

    const users = profileRows.map(user => ({
      id: user.id,
      role: user.role,
      name: user.name,
      email: user.email,
      age: user.age,
      handle: user.handle,
      wallet: fromAmount(user.wallet),
      banned: Boolean(user.banned),
      createdAt: user.created_at
    }));
    const campaigns = campaignRows.map(shapeCampaign);
    const submissions = submissionRows.map(shapeSubmission);
    const payouts = payoutRows.map(transaction => ({
      id: transaction.id,
      userId: transaction.user_id,
      userName: transaction.user?.name || 'Unknown',
      amount: fromAmount(Math.abs(transaction.amount)),
      note: transaction.note,
      createdAt: transaction.created_at
    }));
    const stats = {
      creators: users.filter(user => user.role === 'creator').length,
      clippers: users.filter(user => user.role === 'clipper').length,
      activeCampaigns: campaigns.filter(campaign => campaign.status === 'active').length,
      views: submissions.reduce((sum, submission) => sum + submission.views, 0),
      paidToClippers: campaigns.reduce((sum, campaign) => sum + campaign.spent, 0),
      heldEscrow: campaigns.filter(campaign => campaign.status !== 'ended').reduce((sum, campaign) => sum + campaign.remaining, 0),
      pendingPayouts: payouts.length
    };
    res.json({ stats, users, campaigns, submissions, payouts });
  } catch (error) { next(error); }
});

router.patch('/users/:id/ban', async (req, res, next) => {
  if (!isUuid(req.params.id)) return res.status(404).json({ error: 'User not found.' });
  try {
    const profile = unwrap(await supabase.from('profiles')
      .select('banned')
      .eq('id', req.params.id)
      .neq('role', 'admin')
      .maybeSingle());
    if (!profile) return res.status(404).json({ error: 'User not found.' });
    const banned = !profile.banned;
    unwrap(await supabase.rpc('set_profile_banned', {
      p_user_id: req.params.id,
      p_banned: banned
    }));
    res.json({ message: banned ? 'Account suspended.' : 'Account reinstated.', banned });
  } catch (error) { next(error); }
});

router.patch('/payouts/:id', async (req, res, next) => {
  const action = String(req.body?.action || '');
  if (!['paid', 'reject'].includes(action)) return res.status(400).json({ error: 'Choose paid or reject.' });
  if (!isUuid(req.params.id)) return res.status(404).json({ error: 'Pending payout not found.' });
  try {
    unwrap(await supabase.rpc('decide_payout', {
      p_transaction_id: req.params.id,
      p_action: action
    }));
    res.json({ message: action === 'paid' ? 'Payout marked as paid.' : 'Payout rejected and balance refunded.' });
  } catch (error) {
    if (error.message.includes('PAYOUT_NOT_FOUND')) return res.status(404).json({ error: 'Pending payout not found.' });
    next(error);
  }
});

router.post('/submissions/:id/test-views', async (req, res, next) => {
  if (process.env.NODE_ENV === 'production') return res.status(403).json({ error: 'Test view updates are disabled in production.' });
  if (!isUuid(req.params.id)) return res.status(404).json({ error: 'Submission not found.' });
  const views = Number(req.body?.views);
  if (!Number.isSafeInteger(views) || views < 0 || views > 1000000000) return res.status(400).json({ error: 'Enter a valid non-negative view count.' });
  try {
    const submission = unwrap(await supabase.from('submissions')
      .select('id,views')
      .eq('id', req.params.id)
      .maybeSingle());
    if (!submission) return res.status(404).json({ error: 'Submission not found.' });
    if (views < submission.views) return res.status(400).json({ error: 'Test views cannot be lower than the current view count.' });
    unwrap(await supabase.from('submissions').update({ views }).eq('id', submission.id));
    const payout = await applyEarnings(submission.id);
    res.json({ message: 'Demo view count updated.', payout });
  } catch (error) { next(error); }
});

module.exports = router;
