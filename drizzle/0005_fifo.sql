BEGIN;
LOCK TABLE products IN SHARE ROW EXCLUSIVE MODE;
CREATE TABLE inventory_batches (
 id bigserial PRIMARY KEY, product_id text NOT NULL, source text NOT NULL,
 received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 quantity integer NOT NULL, remaining integer NOT NULL, cost numeric(16,6),
 CHECK (cost IS NULL OR cost >= 0)
);
CREATE INDEX fifo_open ON inventory_batches(product_id,id) WHERE remaining <> 0;
CREATE INDEX fifo_receipts ON inventory_batches(source,product_id);
CREATE TABLE inventory_movements (
 id bigserial PRIMARY KEY, batch_id bigint NOT NULL REFERENCES inventory_batches,
 document text NOT NULL, line text NOT NULL, original_sale text,
 quantity integer NOT NULL, reversed boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX fifo_document ON inventory_movements(document,line) WHERE NOT reversed;
CREATE INDEX fifo_returns ON inventory_movements(original_sale,batch_id) WHERE NOT reversed;
INSERT INTO inventory_batches(product_id,source,quantity,remaining,cost)
 SELECT id,'opening',total_stock,total_stock,nullif(cost_price,0) FROM products WHERE total_stock<>0;

CREATE FUNCTION fifo_move(p text, doc text, item text, qty integer, price numeric DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE b record; n integer; left_qty integer := abs(qty); bid bigint;
BEGIN
 IF qty=0 THEN RETURN; END IF;
 PERFORM id FROM products WHERE id=p FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unknown stock item %',p; END IF;
 IF qty>0 THEN
   INSERT INTO inventory_batches(product_id,source,quantity,remaining,cost)
    VALUES(p,doc,qty,qty,nullif(price,0)) RETURNING id INTO bid;
   INSERT INTO inventory_movements(batch_id,document,line,quantity) VALUES(bid,doc,item,qty);
   FOR b IN SELECT * FROM inventory_batches WHERE product_id=p AND remaining<0 ORDER BY id LOOP
     n:=least(left_qty,-b.remaining);
     UPDATE inventory_batches SET remaining=remaining+n WHERE id=b.id;
     UPDATE inventory_batches SET remaining=remaining-n WHERE id=bid;
     left_qty:=left_qty-n;
     EXIT WHEN left_qty=0;
   END LOOP;
   RETURN;
 END IF;
 FOR b IN SELECT * FROM inventory_batches WHERE product_id=p AND remaining>0 ORDER BY id LOOP
   n:=least(left_qty,b.remaining);
   UPDATE inventory_batches SET remaining=remaining-n WHERE id=b.id;
   INSERT INTO inventory_movements(batch_id,document,line,quantity) VALUES(b.id,doc,item,-n);
   left_qty:=left_qty-n;
   EXIT WHEN left_qty=0;
 END LOOP;
 IF left_qty>0 THEN
   INSERT INTO inventory_batches(product_id,source,quantity,remaining) VALUES(p,'shortage',0,-left_qty) RETURNING id INTO bid;
   INSERT INTO inventory_movements(batch_id,document,line,quantity) VALUES(bid,doc,item,-left_qty);
 END IF;
END $$;

CREATE FUNCTION fifo_new_product() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM fifo_move(new.id,'initial',new.id,new.total_stock,new.cost_price);
 RETURN new;
END $$;
CREATE TRIGGER fifo_initial AFTER INSERT ON products FOR EACH ROW EXECUTE FUNCTION fifo_new_product();

CREATE FUNCTION fifo_reverse(doc text) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE m record; changed boolean:=false;
BEGIN
 FOR m IN SELECT v.*,b.product_id FROM inventory_movements v JOIN inventory_batches b ON b.id=v.batch_id
   WHERE v.document=doc AND NOT v.reversed ORDER BY b.product_id,v.id FOR UPDATE OF v LOOP
   PERFORM id FROM products WHERE id=m.product_id FOR UPDATE;
   UPDATE inventory_batches SET remaining=remaining-m.quantity
    WHERE id=m.batch_id AND (m.quantity<0 OR remaining>=m.quantity);
   IF NOT FOUND THEN RAISE EXCEPTION 'Stock from this receipt has already been used'; END IF;
   UPDATE inventory_movements SET reversed=true WHERE id=m.id;
   changed:=true;
 END LOOP;
 RETURN changed;
END $$;

CREATE FUNCTION fifo_sale(doc text, cancel boolean, legacy boolean DEFAULT false) RETURNS void LANGUAGE plpgsql AS $$
DECLARE i record; tracked boolean;
BEGIN
 tracked:=fifo_reverse(doc);
 FOR i IN SELECT * FROM order_items WHERE order_id=doc AND product_id<>'PRD-CUSTOM' ORDER BY product_id,id LOOP
   IF legacy AND NOT tracked THEN
     PERFORM fifo_move(i.product_id,'legacy-'||doc,i.id,i.quantity+i.free_quantity,i.sale_unit_cost);
   END IF;
   IF NOT cancel THEN
     PERFORM fifo_move(i.product_id,doc,i.id,-(i.quantity+i.free_quantity));
   END IF;
 END LOOP;
END $$;

CREATE FUNCTION fifo_return(doc text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE r record; i record; b record; n integer; needed integer; fallback numeric;
BEGIN
 SELECT * INTO STRICT r FROM sale_returns WHERE id=doc;
 FOR i IN SELECT * FROM sale_return_items WHERE return_id=doc ORDER BY product_id,id LOOP
   IF r.refund_mode='Stock Replacement' THEN
     PERFORM fifo_move(i.product_id,doc,i.id,-i.quantity);
   ELSIF r.return_type<>'Claim' THEN
     PERFORM id FROM products WHERE id=i.product_id FOR UPDATE;
     needed:=i.quantity;
     FOR b IN SELECT v.batch_id,-sum(v.quantity) available FROM inventory_movements v
       JOIN inventory_batches a ON a.id=v.batch_id WHERE a.product_id=i.product_id AND NOT v.reversed
       AND (v.document=r.order_id OR v.original_sale=r.order_id)
       GROUP BY v.batch_id ORDER BY v.batch_id LOOP
       n:=least(needed,b.available);
       IF n>0 THEN
         UPDATE inventory_batches SET remaining=remaining+n WHERE id=b.batch_id;
         INSERT INTO inventory_movements(batch_id,document,line,original_sale,quantity)
           VALUES(b.batch_id,doc,i.id,r.order_id,n);
         needed:=needed-n;
       END IF;
       EXIT WHEN needed=0;
     END LOOP;
     IF needed>0 THEN
       IF EXISTS(SELECT 1 FROM inventory_movements WHERE document=r.order_id AND NOT reversed) THEN
         RAISE EXCEPTION 'Return exceeds allocated sale quantity';
       END IF;
       SELECT CASE WHEN min(sale_unit_cost)=max(sale_unit_cost) AND count(*)=count(sale_unit_cost)
         THEN min(sale_unit_cost) END INTO fallback FROM order_items WHERE order_id=r.order_id AND product_id=i.product_id;
       PERFORM fifo_move(i.product_id,doc,i.id,needed,fallback);
     END IF;
   END IF;
 END LOOP;
END $$;

CREATE FUNCTION fifo_cost(doc text,item text,legacy numeric) RETURNS numeric LANGUAGE sql STABLE AS $$
 SELECT CASE WHEN count(*)=0 THEN legacy WHEN count(b.cost)=count(*) THEN round(sum(abs(v.quantity)*b.cost),2) END
 FROM inventory_movements v JOIN inventory_batches b ON b.id=v.batch_id
 WHERE v.document=doc AND v.line=item AND NOT v.reversed
$$;
CREATE FUNCTION fifo_undo_purchase(doc text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE i record;
BEGIN
 IF NOT fifo_reverse(doc) THEN
   FOR i IN SELECT * FROM purchase_items WHERE purchase_id=doc LOOP
     PERFORM fifo_move(i.product_id,'legacy-'||doc,i.id,-(i.quantity+i.free_quantity));
   END LOOP;
 END IF;
END $$;

CREATE FUNCTION fifo_undo_return(doc text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE i record;
BEGIN
 IF NOT fifo_reverse(doc) THEN
   FOR i IN SELECT a.*,r.return_type,r.refund_mode FROM sale_return_items a JOIN sale_returns r ON a.return_id=r.id WHERE r.id=doc LOOP
     IF i.refund_mode='Stock Replacement' THEN
       PERFORM fifo_move(i.product_id,'legacy-'||doc,i.id,i.quantity,i.replacement_unit_cost);
     ELSIF i.return_type<>'Claim' THEN
       PERFORM fifo_move(i.product_id,'legacy-'||doc,i.id,-i.quantity);
     END IF;
   END LOOP;
 END IF;
END $$;
CREATE FUNCTION fifo_issue(p text,doc text,item text,qty integer) RETURNS numeric LANGUAGE plpgsql AS $$
BEGIN
 PERFORM fifo_move(p,doc,item,-qty);
 RETURN round(fifo_cost(doc,item,NULL)/qty,2);
END $$;
COMMIT;
