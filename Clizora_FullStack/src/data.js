const { supabase, unwrap } = require('./supabase');
const { fromAmount } = require('./money');

const CAMPAIGN_SELECT = '*,creator:profiles!campaigns_creator_id_fkey(name)';
const SUBMISSION_SELECT = `*,
  campaign:campaigns!inner(
    title,creator_id,status,rate_per_1k,budget,spent,
    creator:profiles!campaigns_creator_id_fkey(name)
  ),
  clipper:profiles!submissions_clipper_id_fkey(name,handle,age)`;

async function fetchAll(query) {
  const rows = [];
  for (let start = 0; ; start += 1000) {
    const page = unwrap(await query.range(start, start + 999));
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}

function shapeCampaign(campaign) {
  return {
    id: campaign.id,
    creatorId: campaign.creator_id,
    creatorName: campaign.creator?.name,
    title: campaign.title,
    sourceUrl: campaign.source_url,
    brief: campaign.brief,
    rate: fromAmount(campaign.rate_per_1k),
    budget: fromAmount(campaign.budget),
    spent: fromAmount(campaign.spent),
    remaining: fromAmount(campaign.budget - campaign.spent),
    status: campaign.status,
    createdAt: campaign.created_at
  };
}

function shapeSubmission(submission) {
  const campaign = submission.campaign;
  const clipper = submission.clipper;
  return {
    id: submission.id,
    campaignId: submission.campaign_id,
    campaignTitle: campaign?.title,
    creatorId: campaign?.creator_id,
    creatorName: campaign?.creator?.name,
    clipperId: submission.clipper_id,
    clipperName: clipper?.name,
    clipperHandle: clipper?.handle,
    clipperAge: clipper?.age,
    clipUrl: submission.clip_url,
    status: submission.status,
    views: Number(submission.views),
    paid: fromAmount(submission.paid_amount),
    feedback: submission.feedback || '',
    campaignStatus: campaign?.status,
    createdAt: submission.created_at,
    reviewedAt: submission.reviewed_at
  };
}

async function campaignsFor(user) {
  let query = supabase.from('campaigns').select(CAMPAIGN_SELECT).order('created_at', { ascending: false });
  if (user.role === 'creator') query = query.eq('creator_id', user.id);
  else if (user.role === 'clipper') query = query.eq('status', 'active');
  return (await fetchAll(query)).map(shapeCampaign);
}

async function submissionsFor(user) {
  let query = supabase.from('submissions').select(SUBMISSION_SELECT).order('created_at', { ascending: false });
  if (user.role === 'creator') {
    query = query.eq('campaign.creator_id', user.id);
  } else if (user.role === 'clipper') {
    query = query.eq('clipper_id', user.id);
  }
  return (await fetchAll(query)).map(shapeSubmission);
}

async function transactionsFor(userId, limit) {
  const rows = unwrap(await supabase.from('transactions')
    .select('id,type,amount,note,status,created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(limit));
  return rows.map(transaction => ({
    id: transaction.id,
    type: transaction.type,
    amount: fromAmount(transaction.amount),
    note: transaction.note,
    status: transaction.status,
    createdAt: transaction.created_at
  }));
}

module.exports = {
  CAMPAIGN_SELECT,
  SUBMISSION_SELECT,
  campaignsFor,
  fetchAll,
  shapeCampaign,
  shapeSubmission,
  submissionsFor,
  transactionsFor
};
