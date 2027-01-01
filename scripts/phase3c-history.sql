CREATE TABLE public.cash_register_closing_history (
  id serial PRIMARY KEY,
  session_id text NOT NULL,
  register_date varchar(10) NOT NULL,
  event text NOT NULL,
  actor text NOT NULL,
  reason text,
  snapshot jsonb NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX register_closing_date_idx ON public.cash_register_closing_history(register_date, id);
CREATE TABLE public.financial_audit_logs (
  id serial PRIMARY KEY,
  record_type text NOT NULL,
  record_id text NOT NULL,
  action text NOT NULL,
  actor text NOT NULL,
  reason text,
  before_data jsonb NOT NULL,
  after_data jsonb,
  recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX financial_audit_date_idx ON public.financial_audit_logs(recorded_at, id);
