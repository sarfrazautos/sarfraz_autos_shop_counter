ALTER TABLE public.sale_returns
  ADD COLUMN courier_collection_status varchar(32),
  ADD COLUMN refund_responsibility varchar(20),
  ADD COLUMN courier_adjustment_amount numeric(12,2);

ALTER TABLE public.courier_ledger_transactions
  ADD COLUMN return_id varchar(50) UNIQUE REFERENCES public.sale_returns(id),
  ADD COLUMN original_transaction_id varchar(100) REFERENCES public.courier_ledger_transactions(id),
  ADD COLUMN adjustment_reason text;

CREATE TABLE public.courier_payment_allocations (
  settlement_id varchar(100) NOT NULL REFERENCES public.courier_ledger_transactions(id),
  dispatch_id varchar(100) NOT NULL REFERENCES public.courier_ledger_transactions(id),
  amount numeric(12,2) NOT NULL,
  created_at timestamp DEFAULT now() NOT NULL,
  PRIMARY KEY (settlement_id, dispatch_id),
  CONSTRAINT courier_allocation_positive CHECK (amount > 0)
);
CREATE INDEX courier_allocation_dispatch_idx ON public.courier_payment_allocations (dispatch_id);
