-- Clubhouse presence: RESUME. Members appear again when they press
-- "Appear to members here" (nobody is made visible automatically).
UPDATE private.clubhouse_presence_switch SET enabled = true, changed_at = now(), note = NULL;
SELECT enabled, changed_at FROM private.clubhouse_presence_switch;
