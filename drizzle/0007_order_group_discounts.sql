BEGIN;
CREATE TABLE order_group_discounts (
  line_id text PRIMARY KEY,
  order_id varchar(50) NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  code text NOT NULL,
  name text NOT NULL,
  percent numeric(5,2) NOT NULL CHECK (percent BETWEEN 0 AND 100),
  eligible boolean NOT NULL,
  gross numeric(16,2) NOT NULL CHECK (gross >= 0),
  discount numeric(16,2) NOT NULL CHECK (discount BETWEEN 0 AND gross),
  CHECK (eligible OR discount = 0)
);
CREATE INDEX order_group_invoice ON order_group_discounts(order_id);
COMMIT;
