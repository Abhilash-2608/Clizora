const express = require('express');
const { supabase, unwrap } = require('../supabase');
const { requireAuth, requireRole } = require('../middleware/auth');
const { submissionsFor } = require('../data');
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
    res.json({ submissions: await submissionsFor(req.user) });
  } catch (error) { next(error); }
});

router.post('/', requireRole('clipper'), async (req, res, next) => {
  try {
    const campaignId = String(req.body?.campaignId || '');
    const clipUrl = String(req.body?.clipUrl || '').trim();
    if (!isUuid(campaignId)) return res.status(400).json({ error: 'This campaign is not accepting submissions.' });
    if (!validVideoUrl(clipUrl)) return res.status(400).json({ error: 'Submit a valid YouTube, Instagram, or TikTok clip URL.' });
    const campaign = unwrap(await supabase.from('campaigns').select('id,status').eq('id', campaignId).maybeSingle());
    if (!campaign || campaign.status !== 'active') return res.status(400).json({ error: 'This campaign is not accepting submissions.' });
    const duplicate = unwrap(await supabase.from('submissions').select('id').eq('clip_url', clipUrl).maybeSingle());
    if (duplicate) return res.status(409).json({ error: 'That clip URL has already been submitted.' });

    const submission = unwrap(await supabase.from('submissions').insert({
      campaign_id: campaignId,
      clipper_id: req.user.id,
      clip_url: clipUrl
    }).select('id').single());
    res.status(201).json({ message: 'Clip submitted for creator review.', id: submission.id });
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'That clip URL has already been submitted.' });
    if (error.code === '23503') return res.status(400).json({ error: 'This campaign is not accepting submissions.' });
    next(error);
  }
});

router.patch('/:id/review', requireRole('creator'), async (req, res, next) => {
  const status = String(req.body?.status || '');
  if (!['approved', 'rejected'].includes(status)) return res.status(400).json({ error: 'Choose approved or rejected.' });
  if (!isUuid(req.params.id)) return res.status(404).json({ error: 'Submission not found.' });
  const feedback = String(req.body?.feedback || '').trim().slice(0, 500);
  try {
    unwrap(await supabase.rpc('review_submission', {
      p_submission_id: req.params.id,
      p_creator_id: req.user.id,
      p_status: status,
      p_feedback: feedback || null
    }));
    res.json({ message: status === 'approved' ? 'Clip approved. Eligible view milestones can now earn.' : 'Clip rejected.' });
  } catch (error) {
    if (error.message.includes('SUBMISSION_NOT_FOUND')) return res.status(404).json({ error: 'Submission not found.' });
    if (error.message.includes('SUBMISSION_FORBIDDEN')) return res.status(403).json({ error: 'You can only review submissions on your campaigns.' });
    if (error.message.includes('SUBMISSION_ALREADY_REVIEWED')) return res.status(400).json({ error: 'This submission has already been reviewed.' });
    next(error);
  }
});

module.exports = router;
