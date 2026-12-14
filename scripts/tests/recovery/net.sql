SET search_path=pg_catalog;
SELECT 1/((current_setting('max_worker_processes')='0'
 AND current_setting('listen_addresses')=''
 AND current_setting('pg_net.database_name')='lab_disabled'
 AND NOT EXISTS (SELECT FROM pg_database WHERE datname='lab_disabled')
 AND NOT EXISTS (SELECT FROM pg_extension WHERE extname='pg_cron')
 AND NOT EXISTS (SELECT FROM pg_stat_activity WHERE backend_type ILIKE '%net%' OR backend_type ILIKE '%cron%')
 AND EXISTS (SELECT FROM pg_extension WHERE extname='pg_net' AND extconfig IS NULL AND extversion='0.19.5')
 AND (SELECT count(*)=2 FROM pg_extension WHERE extname IN ('pgsodium','supabase_vault')
       AND cardinality(extconfig)=1)
 AND (SELECT count(*)=3 FROM pg_class WHERE relnamespace='net'::regnamespace
     AND relkind IN ('r','S') AND relpersistence='u')
 AND NOT EXISTS (SELECT FROM net.http_request_queue)
 AND NOT EXISTS (SELECT FROM net._http_response))::int);
-- Direct inert fixture, never invoke an HTTP function. No destination or HTTP endpoint.
INSERT INTO net.http_request_queue(method,url,headers,timeout_milliseconds)
VALUES ('GET','about:blank','{}',1);
SELECT pg_sleep(1);
SELECT 1/(( (SELECT count(*)=1 FROM net.http_request_queue)
 AND NOT EXISTS(SELECT FROM net._http_response))::int);
DELETE FROM net.http_request_queue WHERE url='about:blank';
