ALTER TABLE public.order_items ADD COLUMN sale_unit_cost numeric(10,2);
ALTER TABLE public.sale_return_items ADD COLUMN replacement_unit_cost numeric(10,2);
