CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'clipper',
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  email text,
  age smallint CHECK (age BETWEEN 13 AND 100),
  handle text NOT NULL DEFAULT '',
  wallet numeric(12, 2),
  banned boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DO $profile_compatibility$
DECLARE
  has_wallet_cents boolean;
BEGIN
  ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS email text;
  ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS wallet numeric(12, 2);

  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'profiles'
      AND column_name = 'wallet_cents'
  ) INTO has_wallet_cents;

  IF has_wallet_cents THEN
    EXECUTE 'UPDATE public.profiles SET wallet = wallet_cents::numeric / 100 WHERE wallet IS NULL';
    EXECUTE 'ALTER TABLE public.profiles DROP COLUMN wallet_cents';
  END IF;

  UPDATE public.profiles p
  SET email = lower(btrim(u.email))
  FROM auth.users u
  WHERE u.id = p.id
    AND (p.email IS NULL OR btrim(p.email) = '');

  IF EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE email IS NULL OR btrim(email) = ''
  ) THEN
    RAISE EXCEPTION 'Cannot migrate profiles without a matching Auth email address';
  END IF;

  UPDATE public.profiles SET email = lower(btrim(email));
  UPDATE public.profiles SET wallet = 0 WHERE wallet IS NULL;
  UPDATE public.profiles SET handle = '' WHERE handle IS NULL;

  ALTER TABLE public.profiles ALTER COLUMN email SET NOT NULL;
  ALTER TABLE public.profiles ALTER COLUMN wallet SET DEFAULT 0;
  ALTER TABLE public.profiles ALTER COLUMN wallet SET NOT NULL;
  ALTER TABLE public.profiles ALTER COLUMN handle SET DEFAULT '';
  ALTER TABLE public.profiles ALTER COLUMN handle SET NOT NULL;

  ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_role_check;
  ALTER TABLE public.profiles
    ADD CONSTRAINT profiles_role_check CHECK (role IN ('creator', 'clipper', 'admin'));
  ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_wallet_check;
  ALTER TABLE public.profiles
    ADD CONSTRAINT profiles_wallet_check CHECK (wallet >= 0);
END;
$profile_compatibility$;

CREATE UNIQUE INDEX IF NOT EXISTS profiles_email_unique_idx ON public.profiles (email);

CREATE TABLE IF NOT EXISTS public.campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 3 AND 120),
  source_url text NOT NULL,
  brief text NOT NULL CHECK (char_length(brief) BETWEEN 10 AND 2000),
  rate_per_1k numeric(10, 2) NOT NULL CHECK (rate_per_1k > 0),
  budget numeric(12, 2) NOT NULL CHECK (budget >= rate_per_1k),
  spent numeric(12, 2) NOT NULL DEFAULT 0 CHECK (spent >= 0 AND spent <= budget),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'ended')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES public.campaigns (id) ON DELETE CASCADE,
  clipper_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  clip_url text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  feedback text,
  views bigint NOT NULL DEFAULT 0 CHECK (views >= 0),
  eligible_views_base bigint NOT NULL DEFAULT 0 CHECK (eligible_views_base >= 0),
  paid_views bigint NOT NULL DEFAULT 0 CHECK (paid_views >= 0),
  paid_amount numeric(12, 2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz
);

CREATE TABLE IF NOT EXISTS public.transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('deposit', 'escrow', 'earning', 'withdraw', 'refund')),
  amount numeric(12, 2) NOT NULL,
  note text NOT NULL,
  status text NOT NULL DEFAULT 'done' CHECK (status IN ('done', 'request', 'paid', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS campaigns_creator_created_idx ON public.campaigns (creator_id, created_at DESC);
CREATE INDEX IF NOT EXISTS campaigns_status_created_idx ON public.campaigns (status, created_at DESC);
CREATE INDEX IF NOT EXISTS submissions_campaign_created_idx ON public.submissions (campaign_id, created_at DESC);
CREATE INDEX IF NOT EXISTS submissions_clipper_created_idx ON public.submissions (clipper_id, created_at DESC);
CREATE INDEX IF NOT EXISTS transactions_user_created_idx ON public.transactions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS transactions_pending_payouts_idx ON public.transactions (created_at)
  WHERE type = 'withdraw' AND status = 'request';

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.profiles, public.campaigns, public.submissions, public.transactions
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.profiles TO authenticated;

DROP POLICY IF EXISTS "Users can read their own profile" ON public.profiles;
DROP POLICY IF EXISTS profiles_read_self ON public.profiles;
CREATE POLICY profiles_read_self ON public.profiles
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = id);

CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  profile_role text;
  profile_name text;
  profile_age smallint;
  age_value text;
BEGIN
  profile_role := CASE
    WHEN NEW.raw_user_meta_data ->> 'role' IN ('creator', 'clipper')
      THEN NEW.raw_user_meta_data ->> 'role'
    ELSE 'clipper'
  END;
  profile_name := COALESCE(
    NULLIF(btrim(NEW.raw_user_meta_data ->> 'name'), ''),
    NULLIF(btrim(NEW.raw_user_meta_data ->> 'full_name'), ''),
    'New user'
  );
  age_value := NULLIF(NEW.raw_user_meta_data ->> 'age', '');

  IF char_length(profile_name) < 2 OR char_length(profile_name) > 80 THEN
    RAISE EXCEPTION 'Profile name must be between 2 and 80 characters';
  END IF;

  IF age_value IS NOT NULL THEN
    IF age_value !~ '^[0-9]{1,3}$' THEN
      RAISE EXCEPTION 'Profile age must be a whole number between 13 and 100';
    END IF;
    profile_age := age_value::smallint;
    IF profile_age < 13 OR profile_age > 100 THEN
      RAISE EXCEPTION 'Profile age must be between 13 and 100';
    END IF;
  END IF;

  IF NEW.email IS NULL THEN
    RAISE EXCEPTION 'An email address is required';
  END IF;

  INSERT INTO public.profiles (id, role, name, email, age, handle)
  VALUES (
    NEW.id,
    profile_role,
    profile_name,
    lower(NEW.email),
    profile_age,
    COALESCE(NEW.raw_user_meta_data ->> 'handle', '')
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

CREATE OR REPLACE FUNCTION public.set_profile_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS set_profiles_updated_at ON public.profiles;
CREATE TRIGGER set_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_profile_updated_at();

CREATE OR REPLACE FUNCTION public.sync_auth_user_email()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.email IS DISTINCT FROM OLD.email THEN
    UPDATE public.profiles SET email = lower(NEW.email) WHERE id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_email_updated ON auth.users;
CREATE TRIGGER on_auth_user_email_updated
  AFTER UPDATE OF email ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.sync_auth_user_email();

CREATE OR REPLACE FUNCTION public.create_campaign(
  p_creator_id uuid,
  p_title text,
  p_source_url text,
  p_brief text,
  p_rate numeric,
  p_budget numeric
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  campaign_id uuid;
BEGIN
  UPDATE public.profiles
  SET wallet = wallet - p_budget
  WHERE id = p_creator_id AND role = 'creator' AND wallet >= p_budget;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_ENOUGH_FUNDS';
  END IF;

  INSERT INTO public.campaigns (creator_id, title, source_url, brief, rate_per_1k, budget)
  VALUES (p_creator_id, p_title, p_source_url, p_brief, p_rate, p_budget)
  RETURNING id INTO campaign_id;

  INSERT INTO public.transactions (user_id, type, amount, note)
  VALUES (p_creator_id, 'escrow', -p_budget, 'Budget locked · ' || p_title);
  RETURN campaign_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_campaign_status(
  p_campaign_id uuid,
  p_actor_id uuid,
  p_is_admin boolean,
  p_status text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  current_campaign public.campaigns%ROWTYPE;
  refund_amount numeric(12, 2);
BEGIN
  SELECT * INTO current_campaign
  FROM public.campaigns
  WHERE id = p_campaign_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'CAMPAIGN_NOT_FOUND';
  END IF;
  IF NOT p_is_admin AND current_campaign.creator_id <> p_actor_id THEN
    RAISE EXCEPTION 'CAMPAIGN_FORBIDDEN';
  END IF;
  IF p_status NOT IN ('active', 'paused', 'ended') THEN
    RAISE EXCEPTION 'INVALID_CAMPAIGN_STATUS';
  END IF;
  IF current_campaign.status = 'ended' AND p_status <> 'ended' THEN
    RAISE EXCEPTION 'CAMPAIGN_ALREADY_ENDED';
  END IF;

  IF p_status = 'ended' AND current_campaign.status <> 'ended' THEN
    refund_amount := current_campaign.budget - current_campaign.spent;
    IF refund_amount > 0 THEN
      UPDATE public.profiles SET wallet = wallet + refund_amount
      WHERE id = current_campaign.creator_id;
      INSERT INTO public.transactions (user_id, type, amount, note)
      VALUES (
        current_campaign.creator_id,
        'refund',
        refund_amount,
        'Unspent budget · ' || current_campaign.title
      );
    END IF;
  END IF;
  UPDATE public.campaigns SET status = p_status WHERE id = p_campaign_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.review_submission(
  p_submission_id uuid,
  p_creator_id uuid,
  p_status text,
  p_feedback text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  current_submission public.submissions%ROWTYPE;
  campaign_creator_id uuid;
BEGIN
  SELECT s.* INTO current_submission
  FROM public.submissions s
  JOIN public.campaigns c ON c.id = s.campaign_id
  WHERE s.id = p_submission_id
  FOR UPDATE OF s;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SUBMISSION_NOT_FOUND';
  END IF;
  SELECT c.creator_id INTO campaign_creator_id
  FROM public.campaigns c
  WHERE c.id = current_submission.campaign_id;
  IF campaign_creator_id <> p_creator_id THEN
    RAISE EXCEPTION 'SUBMISSION_FORBIDDEN';
  END IF;
  IF current_submission.status <> 'pending' THEN
    RAISE EXCEPTION 'SUBMISSION_ALREADY_REVIEWED';
  END IF;
  IF p_status NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'INVALID_SUBMISSION_STATUS';
  END IF;
  UPDATE public.submissions
  SET status = p_status,
      feedback = p_feedback,
      eligible_views_base = views,
      reviewed_at = now()
  WHERE id = p_submission_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.add_demo_deposit(
  p_user_id uuid,
  p_amount numeric,
  p_note text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.profiles SET wallet = wallet + p_amount
  WHERE id = p_user_id AND role = 'creator';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PROFILE_NOT_FOUND';
  END IF;
  INSERT INTO public.transactions (user_id, type, amount, note)
  VALUES (p_user_id, 'deposit', p_amount, p_note);
END;
$$;

CREATE OR REPLACE FUNCTION public.request_payout(
  p_user_id uuid,
  p_amount numeric,
  p_note text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.profiles SET wallet = wallet - p_amount
  WHERE id = p_user_id AND role = 'clipper' AND wallet >= p_amount;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'INSUFFICIENT_BALANCE';
  END IF;
  INSERT INTO public.transactions (user_id, type, amount, note, status)
  VALUES (p_user_id, 'withdraw', -p_amount, p_note, 'request');
END;
$$;

CREATE OR REPLACE FUNCTION public.decide_payout(
  p_transaction_id uuid,
  p_action text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  payout public.transactions%ROWTYPE;
BEGIN
  SELECT * INTO payout
  FROM public.transactions
  WHERE id = p_transaction_id AND type = 'withdraw' AND status = 'request'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PAYOUT_NOT_FOUND';
  END IF;
  IF p_action NOT IN ('paid', 'reject') THEN
    RAISE EXCEPTION 'INVALID_PAYOUT_ACTION';
  END IF;

  IF p_action = 'paid' THEN
    UPDATE public.transactions SET status = 'paid' WHERE id = payout.id;
  ELSE
    UPDATE public.transactions SET status = 'rejected' WHERE id = payout.id;
    UPDATE public.profiles SET wallet = wallet + abs(payout.amount)
    WHERE id = payout.user_id;
    INSERT INTO public.transactions (user_id, type, amount, note)
    VALUES (payout.user_id, 'refund', abs(payout.amount), 'Rejected payout request refunded');
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.apply_submission_earnings(p_submission_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  current_submission public.submissions%ROWTYPE;
  current_campaign public.campaigns%ROWTYPE;
  clipper public.profiles%ROWTYPE;
  eligible_views bigint;
  earned_amount numeric(12, 2);
  outstanding_amount numeric(12, 2);
  budget_remaining numeric(12, 2);
  payout_amount numeric(12, 2);
BEGIN
  SELECT * INTO current_submission
  FROM public.submissions
  WHERE id = p_submission_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('paid', 0, 'reason', 'not-found');
  END IF;

  SELECT * INTO current_campaign
  FROM public.campaigns
  WHERE id = current_submission.campaign_id
  FOR UPDATE;
  SELECT * INTO clipper
  FROM public.profiles
  WHERE id = current_submission.clipper_id
  FOR UPDATE;

  IF current_submission.status <> 'approved'
     OR current_campaign.status <> 'active'
     OR clipper.banned THEN
    RETURN jsonb_build_object('paid', 0, 'reason', 'not-eligible');
  END IF;

  eligible_views := greatest(0, current_submission.views - current_submission.eligible_views_base);
  earned_amount := floor(eligible_views::numeric / 1000) * current_campaign.rate_per_1k;
  outstanding_amount := greatest(0, earned_amount - current_submission.paid_amount);
  budget_remaining := greatest(0, current_campaign.budget - current_campaign.spent);
  payout_amount := least(outstanding_amount, budget_remaining);

  IF payout_amount <= 0 THEN
    RETURN jsonb_build_object('paid', 0, 'reason', 'no-new-milestone');
  END IF;

  UPDATE public.profiles SET wallet = wallet + payout_amount WHERE id = clipper.id;
  UPDATE public.campaigns SET spent = spent + payout_amount WHERE id = current_campaign.id;
  UPDATE public.submissions
  SET paid_amount = paid_amount + payout_amount,
      paid_views = least(
        eligible_views,
        floor((current_submission.paid_amount + payout_amount) / current_campaign.rate_per_1k) * 1000
      )
  WHERE id = current_submission.id;
  INSERT INTO public.transactions (user_id, type, amount, note)
  VALUES (
    clipper.id,
    'earning',
    payout_amount,
    current_campaign.title || ' · view milestone payout'
  );

  IF current_campaign.spent + payout_amount >= current_campaign.budget THEN
    UPDATE public.campaigns SET status = 'ended' WHERE id = current_campaign.id;
  END IF;
  RETURN jsonb_build_object('paid', payout_amount, 'reason', 'paid');
END;
$$;

CREATE OR REPLACE FUNCTION public.set_profile_banned(p_user_id uuid, p_banned boolean)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  current_banned boolean;
BEGIN
  UPDATE public.profiles
  SET banned = p_banned
  WHERE id = p_user_id AND role <> 'admin'
  RETURNING banned INTO current_banned;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'USER_NOT_FOUND';
  END IF;
  RETURN current_banned;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_auth_user() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_profile_updated_at() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_auth_user_email() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_campaign(uuid, text, text, text, numeric, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.update_campaign_status(uuid, uuid, boolean, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.review_submission(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.add_demo_deposit(uuid, numeric, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.request_payout(uuid, numeric, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.decide_payout(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.apply_submission_earnings(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_profile_banned(uuid, boolean) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.create_campaign(uuid, text, text, text, numeric, numeric) TO service_role;
GRANT EXECUTE ON FUNCTION public.update_campaign_status(uuid, uuid, boolean, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.review_submission(uuid, uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.add_demo_deposit(uuid, numeric, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.request_payout(uuid, numeric, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.decide_payout(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.apply_submission_earnings(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.set_profile_banned(uuid, boolean) TO service_role;
GRANT ALL ON TABLE public.profiles, public.campaigns, public.submissions, public.transactions TO service_role;
