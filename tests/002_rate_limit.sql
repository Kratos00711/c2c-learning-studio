BEGIN;
SET LOCAL search_path=public,pg_catalog;
SELECT plan(14);
INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES
('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000101',now()+interval '1 day'),
('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000102',now()-interval '1 day');
SELECT ok(NOT has_function_privilege('anon','venture_cmd.take_budget(text,uuid)','EXECUTE'),'anon cannot consume budget');
SELECT ok(NOT has_function_privilege('authenticated','venture_cmd.take_budget(text,uuid)','EXECUTE'),'authenticated cannot consume budget');
SELECT ok(NOT has_function_privilege('venture_worker','venture_cmd.take_budget(text,uuid)','EXECUTE'),'worker cannot consume budget');
SELECT ok(NOT has_schema_privilege('venture_gateway','venture_limits','USAGE'),'gateway cannot edit counters');
SET LOCAL ROLE venture_gateway;
SELECT ok(venture_cmd.take_budget('preauth',NULL),'global budget permits first request');
SELECT throws_ok('SELECT venture_cmd.take_budget(''bogus'',NULL)','22023',NULL,'invalid route rejected');
SELECT throws_ok('SELECT venture_cmd.take_budget(''preauth'',''00000000-0000-0000-0000-000000000101'')','22023',NULL,'global budget cannot be sharded by subject');
SELECT ok(NOT venture_cmd.take_budget('submit','00000000-0000-0000-0000-000000000999'),'unknown subject rejected');
SELECT ok(NOT venture_cmd.take_budget('submit','00000000-0000-0000-0000-000000000102'),'expired subject rejected');
SELECT ok(venture_cmd.take_budget('submit','00000000-0000-0000-0000-000000000101'),'eligible subject accepted');
RESET ROLE;
-- A future bucket is a deterministic simulation of a backwards clock change;
-- requests fail closed instead of resetting a newer bucket.
UPDATE venture_limits.buckets SET window_start=date_trunc('minute',clock_timestamp())+interval '1 hour', hits=5 WHERE route='submit';
SET LOCAL ROLE venture_gateway;
SELECT ok(NOT venture_cmd.take_budget('submit','00000000-0000-0000-0000-000000000101'),'clock regression cannot reopen budget');
RESET ROLE;
UPDATE venture_limits.buckets SET window_start=date_trunc('minute',clock_timestamp())-interval '1 hour' WHERE route='submit';
SET LOCAL ROLE venture_gateway;
SELECT ok(venture_cmd.take_budget('submit','00000000-0000-0000-0000-000000000101'),'expired window resets');
RESET ROLE;
SELECT is((SELECT hits FROM venture_limits.buckets WHERE route='submit'),1,'new window starts at one');
SELECT is((SELECT count(*) FROM venture_limits.buckets),2::bigint,'unrecognised subjects do not allocate buckets');
SELECT * FROM finish();
ROLLBACK;
