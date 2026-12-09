-- ENZO shop: one-time text update (Dec 2026). Safe to run more than once.
-- Each line changes a value only while it still holds the old text, so anything edited in the admin panel is left alone.
-- Applied 2026-12-09 in the D1 console. To run again by hand:
--   npx wrangler d1 execute enzo-shop --remote --file=migrate-v3-copy.sql

UPDATE products SET description = 'Matte PV fabric in ' || lower(colour) || ', sold unstitched as one 4 m piece.'
  WHERE article = 'Ayrish' AND description = 'Matte fabric in ' || lower(colour) || ', sold unstitched.';

UPDATE products SET description = 'PV blend fabric in ' || lower(colour) || ', made by ENZO from yarn to finish. Sold unstitched as one 4 m piece.'
  WHERE article = 'Moses' AND description = 'Finished PV Blend fabric in ' || lower(colour) || ', sold as one whole piece.';

UPDATE products SET note = 'The selvedge carries our Wostar Wool mark. The fabric is a PV (polyester-viscose) blend, not wool.'
  WHERE article = 'Moses' AND note = 'The woven edge reads “Wostar Wool”. The fabric is a PV (polyester-viscose) blend, not wool.';

UPDATE products SET length_m = 4 WHERE length_m IS NULL AND article IN ('Ayrish', 'Moses');

UPDATE settings SET value = json_set(value, '$.announcements', json('["Ayrish is here, in black and navy","Finished from our own greige, sold direct","Reserve online, pay by Raast","One piece, one buyer","Follow @enzoretail"]'))
  WHERE key = 'shop' AND json_extract(value, '$.announcements') = '["Ayrish is here, in black and navy","Reserve online, pay by Raast","One piece, one buyer","Follow @enzoretail"]';

UPDATE settings SET value = json_set(value, '$.collections."Shop all".intro', 'Men''s unstitched fabric, finished from our own greige and sold by the whole piece. Pick a colour, reserve it on WhatsApp and pay once we confirm.')
  WHERE key = 'shop' AND json_extract(value, '$.collections."Shop all".intro') = 'Men''s unstitched fabric, sold by the whole piece. Pick a colour, reserve it on WhatsApp and pay once we confirm.';

UPDATE settings SET value = json_set(value, '$.collections.Ayrish.intro', 'Matte PV (90% polyester, 10% viscose) fabric for shalwar kameez, in black and navy. Sold unstitched, 4 m a piece.')
  WHERE key = 'shop' AND json_extract(value, '$.collections.Ayrish.intro') = 'Matte men''s fabric for shalwar kameez, in black and navy. Sold unstitched.';

UPDATE settings SET value = json_set(value, '$.collections."PV Blend".intro', 'PV blend suiting made by ENZO from yarn to finish. Sold unstitched, 4 m a piece.')
  WHERE key = 'shop' AND json_extract(value, '$.collections."PV Blend".intro') = 'Polyester-viscose suiting with a crisp drape and easy care. Sold unstitched, by the whole piece.';
