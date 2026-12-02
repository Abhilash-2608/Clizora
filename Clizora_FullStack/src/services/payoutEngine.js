const { supabase, unwrap } = require('../supabase');

async function applyEarnings(submissionId) {
  return unwrap(await supabase.rpc('apply_submission_earnings', {
    p_submission_id: submissionId
  }));
}

module.exports = { applyEarnings };
