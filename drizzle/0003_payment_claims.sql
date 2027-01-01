CREATE TABLE public.payment_claims (
  fingerprint text PRIMARY KEY,
  owner_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
