-- Synthetic only. No role creation from supplied names, dump SQL or source metadata.
CREATE ROLE synthetic_api NOLOGIN;
GRANT authenticated TO synthetic_api;
ALTER ROLE synthetic_api SET statement_timeout TO 5000;
DO $$
BEGIN
 FOR i IN 1..13 LOOP
   EXECUTE format('CREATE ROLE %I NOLOGIN', 'fixture_'||i);
   EXECUTE format('GRANT anon TO %I', 'fixture_'||i);
   IF i <= 5 THEN EXECUTE format('GRANT authenticated TO %I', 'fixture_'||i); END IF;
   IF i <= 8 THEN EXECUTE format('ALTER ROLE %I SET statement_timeout TO 5000','fixture_'||i); END IF;
 END LOOP;
END $$;
