BEGIN;
CREATE TABLE sandbox_merchants (
 id text PRIMARY KEY, account text UNIQUE, created timestamptz(3) NOT NULL DEFAULT now()
);
CREATE TABLE sandbox_orders (
 id text PRIMARY KEY, seller text NOT NULL REFERENCES sandbox_merchants(id), kind text NOT NULL,
 amount integer NOT NULL CHECK(amount=100), fee integer NOT NULL CHECK(fee>=0 AND fee<amount),
 intent text UNIQUE, refund text UNIQUE, state text NOT NULL DEFAULT 'pending',
 created timestamptz(3) NOT NULL DEFAULT now(), UNIQUE(seller,kind)
);
CREATE TABLE sandbox_events (
 id text PRIMARY KEY, seller text NOT NULL, actor text NOT NULL, action text NOT NULL, intent text,
 created timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX sandbox_events_seller_created_idx ON sandbox_events(seller,created);
COMMIT;
