BEGIN;
CREATE TABLE product_groups (
  code text PRIMARY KEY CHECK (code ~ '^[A-Z]{1,4}$'),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 60),
  active boolean NOT NULL DEFAULT true,
  discount numeric(5,2) NOT NULL DEFAULT 0 CHECK (discount BETWEEN 0 AND 100),
  reward numeric(5,2) NOT NULL DEFAULT 0 CHECK (reward BETWEEN 0 AND 100),
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE TABLE product_group_assignments (
  id bigserial PRIMARY KEY,
  product_id text NOT NULL,
  group_code text REFERENCES product_groups(code),
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX group_product_latest ON product_group_assignments(product_id,id DESC);
INSERT INTO product_groups(code,name) VALUES ('A','Group A'),('B','Group B'),('C','Group C'),('D','Group D');
COMMIT;
