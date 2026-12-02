const express = require('express');
const { supabase } = require('../supabase');
const { fromAmount } = require('../money');
const { requireAuth, publicUser } = require('../middleware/auth');
const { campaignsFor, fetchAll, submissionsFor, transactionsFor } = require('../data');

const router = express.Router();

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const user = req.user;
    const [campaigns, submissions, transactions] = await Promise.all([
      campaignsFor(user),
      submissionsFor(user),
      transactionsFor(user.id, 12)
    ]);
    const response = {
      user: publicUser(user),
      campaigns,
      submissions,
      transactions,
      demoMode: process.env.NODE_ENV !== 'production'
    };

    if (user.role === 'creator') {
      response.stats = {
        wallet: fromAmount(user.wallet),
        views: submissions.reduce((sum, submission) => sum + submission.views, 0),
        liveCampaigns: campaigns.filter(campaign => campaign.status === 'active').length,
        awaitingReview: submissions.filter(submission => submission.status === 'pending').length,
        paid: campaigns.reduce((sum, campaign) => sum + campaign.spent, 0)
      };
    } else if (user.role === 'clipper') {
      response.stats = {
        wallet: fromAmount(user.wallet),
        earned: submissions.reduce((sum, submission) => sum + submission.paid, 0),
        views: submissions.reduce((sum, submission) => sum + submission.views, 0),
        joined: new Set(submissions.map(submission => submission.campaignId)).size
      };
    } else {
      const profiles = await fetchAll(supabase.from('profiles')
        .select('role')
        .neq('role', 'admin'));
      const pendingPayouts = await supabase.from('transactions')
        .select('id', { count: 'exact', head: true })
        .eq('type', 'withdraw')
        .eq('status', 'request');
      if (pendingPayouts.error) throw pendingPayouts.error;
      response.stats = {
        users: profiles.length,
        creators: profiles.filter(profile => profile.role === 'creator').length,
        clippers: profiles.filter(profile => profile.role === 'clipper').length,
        activeCampaigns: campaigns.filter(campaign => campaign.status === 'active').length,
        views: submissions.reduce((sum, submission) => sum + submission.views, 0),
        paid: campaigns.reduce((sum, campaign) => sum + campaign.spent, 0),
        pendingPayouts: pendingPayouts.count || 0
      };
    }
    res.json(response);
  } catch (error) { next(error); }
});

module.exports = router;
