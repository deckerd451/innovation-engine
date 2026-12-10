-- Rollback for 20261210c_hpoe_meeting_origin.sql. Drops both functions and
-- the table, deleting every recorded answer. Nothing else is touched.
-- Idempotent.
BEGIN;
DROP FUNCTION IF EXISTS public.hpoe_answer_meeting_origin(uuid, uuid, boolean);
DROP FUNCTION IF EXISTS public.hpoe_meeting_origin(uuid);
DROP FUNCTION IF EXISTS public.hpoe_meeting_origin_questions(uuid);
DROP TABLE IF EXISTS public.hpoe_meeting_origin;
COMMIT;
