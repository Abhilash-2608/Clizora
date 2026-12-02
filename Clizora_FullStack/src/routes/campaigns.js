const express = require('express');
const { supabase, unwrap } = require('../supabase');
const { toCents, fromCents } = require('../money');
const { requireAuth, requireRole } = require('../middleware/auth');
const { CAMPAIGN_SELECT, campaignsFor, shapeCampaign } = require('../data');
const { isUuid } = require('../validation');

const router = express.Router();
const validVideoUrl = (value) => {
  try {
    const u = new URL(value);
    return ['https:', 'http:'].includes(u.protocol) && /(^|\.)(youtube\.com|youtu\.be|instagram\.com|tiktok\.com)$/i.test(u.hostname);
  } catch { return false; }
};

router.use(requireAuth);
router.get('/', async (req, res, next) => {
  try {
    res.json({ campaigns: await campaignsFor(req.user) });
  } catch (error) { next(error); }
});

router.post('/', requireRole('creator'), async (req, res, next) => {
  try {
    const title = String(req.body?.title || '').trim();
    const sourceUrl = String(req.body?.sourceUrl || '').trim();
    const brief = String(req.body?.brief || '').trim();
    const rateCents = toCents(req.body?.rate);
    const budgetCents = toCents(req.body?.budget);
    if (title.length < 3 || title.length > 120) return res.status(400).json({ error: 'Campaign title must be 3–120 characters.' });
    if (!validVideoUrl(sourceUrl)) return res.status(400).json({ error: 'Use a valid YouTube, Instagram, or TikTok source video URL.' });
    if (brief.length < 10 || brief.length > 2000) return res.status(400).json({ error: 'Campaign requirements must be 10–2,000 characters.' });
    if (!Number.isSafeInteger(rateCents) || rateCents < 1 || !Number.isSafeInteger(budgetCents) || budgetCents < rateCents) {
      return res.status(400).json({ error: 'Set a positive rate and a budget at least as large as one rate payment.' });
    }

    const campaignId = unwrap(await supabase.rpc('create_campaign', {
      p_creator_id: req.user.id,
      p_title: title,
      p_source_url: sourceUrl,
      p_brief: brief,
      p_rate: fromCents(rateCents),
      p_budget: fromCents(budgetCents)
    }));
    const campaign = unwrap(await supabase.from('campaigns').select(CAMPAIGN_SELECT).eq('id', campaignId).single());
    res.status(201).json({ campaign: shapeCampaign(campaign) });
  } catch (error) {
    if (error.message.includes('NOT_ENOUGH_FUNDS')) {
      return res.status(400).json({ error: 'Not enough wallet balance. Add funds before launching this campaign.' });
    }
    next(error);
  }
});

router.patch('/:id/status', requireRole('creator', 'admin'), async (req, res, next) => {
  const action = String(req.body?.status || '');
  if (!['active', 'paused', 'ended'].includes(action)) return res.status(400).json({ error: 'Choose active, paused, or ended.' });
  if (!isUuid(req.params.id)) return res.status(404).json({ error: 'Campaign not found.' });
  try {
    unwrap(await supabase.rpc('update_campaign_status', {
      p_campaign_id: req.params.id,
      p_actor_id: req.user.id,
      p_is_admin: req.user.role === 'admin',
      p_status: action
    }));
    res.json({ message: action === 'ended' ? 'Campaign ended and unused budget returned.' : `Campaign ${action}.` });
  } catch (error) {
    if (error.message.includes('CAMPAIGN_NOT_FOUND')) return res.status(404).json({ error: 'Campaign not found.' });
    if (error.message.includes('CAMPAIGN_FORBIDDEN')) return res.status(403).json({ error: 'You do not own this campaign.' });
    if (error.message.includes('CAMPAIGN_ALREADY_ENDED')) return res.status(400).json({ error: 'An ended campaign cannot be restarted.' });
    next(error);
  }
});

module.exports = router;
