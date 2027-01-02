BEGIN;
CREATE TABLE order_product_rewards (
  order_id varchar(50) NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id varchar(50) NOT NULL,
  code text NOT NULL,
  name text NOT NULL,
  rate numeric(5,2) NOT NULL CONSTRAINT reward_rate CHECK (rate BETWEEN 0 AND 100),
  PRIMARY KEY (order_id, product_id)
);
COMMIT;
