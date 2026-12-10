-- DISPOSABLE LOCAL DATABASE ONLY. Seed for 20261210b_hpoe_open_audience
-- (run-db-tests.sh), after the minimal bootstrap, the HPOE bootstrap and
-- 20261128. Accounts ...01-...09; account 1 is the pilot (operator row).
--   profiles with accounts: 1, 2, 3, 4      unclaimed profile: c5 (no account)
--   account 6 has no profile                 accounts 7, 8: claimed/created later
INSERT INTO auth.users SELECT ('00000000-0000-4000-8000-00000000000' || n)::uuid FROM generate_series(1, 9) n;
INSERT INTO public.community (id, user_id, name, skills, is_hidden, is_disabled)
SELECT ('10000000-0000-4000-8000-00000000000' || n)::uuid, ('00000000-0000-4000-8000-00000000000' || n)::uuid, 'Synthetic ' || n, ARRAY['gardening'], false, false
FROM generate_series(1, 4) n;
INSERT INTO public.community (id, user_id, name) VALUES ('10000000-0000-4000-8000-000000000005', NULL, 'Unclaimed 5');
INSERT INTO public.hpoe_audience (user_id) VALUES ('00000000-0000-4000-8000-000000000001');
