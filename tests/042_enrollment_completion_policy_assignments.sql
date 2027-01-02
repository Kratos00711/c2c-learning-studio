BEGIN;
SELECT plan(60);
\set org '6a000000-0000-4000-8000-000000000001'
\set other '6a000000-0000-4000-8000-000000000002'
\set course '6a000000-0000-4000-8000-000000000003'
\set course2 '6a000000-0000-4000-8000-000000000004'
\set author '6a000000-0000-4000-8000-000000000011'
\set learner '6a000000-0000-4000-8000-000000000012'
\set reviewer '6a000000-0000-4000-8000-000000000013'
\set learner2 '6a000000-0000-4000-8000-000000000014'
\set outsider '6a000000-0000-4000-8000-000000000015'
\set author_only '6a000000-0000-4000-8000-000000000016'
\set request1 '6a000000-0000-4000-8000-000000000021'
\set request2 '6a000000-0000-4000-8000-000000000022'
\set request3 '6a000000-0000-4000-8000-000000000023'
\set request4 '6a000000-0000-4000-8000-000000000024'
INSERT INTO venture_data.organizations(org_id) VALUES (:'org'),(:'other');
INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES
 (:'author',:'author',now()+interval '1 day'),(:'learner',:'learner',now()+interval '1 day'),
 (:'reviewer',:'reviewer',now()+interval '1 day'),(:'learner2',:'learner2',now()+interval '1 day'),
 (:'outsider',:'outsider',now()+interval '1 day'),(:'author_only',:'author_only',now()+interval '1 day');
INSERT INTO venture_data.org_members(org_id,person_id,can_author) VALUES (:'org',:'author',true),(:'org',:'reviewer',false),(:'org',:'author_only',true);
INSERT INTO venture_data.courses(org_id,course_id,title) VALUES (:'org',:'course','Assigned completion policy'),(:'org',:'course2','No completion policy');
INSERT INTO venture_data.course_staff(org_id,course_id,person_id,can_grade) VALUES (:'org',:'course',:'author',true),(:'org',:'course',:'reviewer',true),(:'org',:'course',:'author_only',false);
INSERT INTO venture_data.enrollments(org_id,course_id,person_id) VALUES (:'org',:'course',:'learner'),(:'org',:'course',:'learner2');
SELECT venture_cmd.create_text_lab(:'author',:'org',:'course','Required assigned lab','Instructions') AS lab \gset
SELECT venture_cmd.submit_text_lab(:'learner',:'org',:'lab','Synthetic learner source') AS submission \gset
SELECT venture_cmd.review_text_lab(:'author',:'org',:'submission',80,'Synthetic released score');
SELECT venture_cmd.release_lab_grade(:'author',:'org',:'submission');
SELECT jsonb_build_object('quizzes','[]'::jsonb,'labs',jsonb_build_array(jsonb_build_object('assessmentId',:'lab','minimumScore',50))) AS rules1 \gset
SELECT jsonb_build_object('quizzes','[]'::jsonb,'labs',jsonb_build_array(jsonb_build_object('assessmentId',:'lab','minimumScore',70))) AS rules2 \gset
SELECT jsonb_build_object('quizzes','[]'::jsonb,'labs',jsonb_build_array(jsonb_build_object('assessmentId',:'lab','minimumScore',90))) AS rules3 \gset
SELECT venture_cmd.publish_completion_policy(:'author',:'org',:'course',0,gen_random_uuid(),:'rules1');
SELECT venture_cmd.publish_completion_policy(:'author',:'org',:'course',1,gen_random_uuid(),:'rules2');
SET LOCAL ROLE venture_gateway;
SELECT is((venture_cmd.student_completion_policy_assignment(:'learner2',:'org',:'course')->>'assignmentVersion')::int,0,'no assignment row means assignment version zero');
SELECT is(venture_cmd.student_completion_policy_assignment(:'learner2',:'org',:'course')->>'followsLatest','true','no assignment follows latest by default');
SELECT is((venture_cmd.student_completion_policy_assignment(:'learner2',:'org',:'course')->'policy'->>'version')::int,2,'default learner sees the effective latest policy snapshot');
SELECT is(venture_cmd.assign_enrollment_completion_policy(:'author',:'org',:'course',:'learner',0,1,:'request1')->>'assignmentVersion','1','first policy pin creates assignment version one');
SELECT is(venture_cmd.assign_enrollment_completion_policy(:'author',:'org',:'course',:'learner',0,1,:'request1')->>'policyVersion','1','identical request retry returns its original pinned policy');
SELECT throws_ok(format('SELECT venture_cmd.assign_enrollment_completion_policy(%L,%L,%L,%L,0,1,%L)',:'author',:'org',:'course',:'learner',gen_random_uuid()),'P6323','completion assignment changed','stale assignment version cannot overwrite');
SELECT throws_ok(format('SELECT venture_cmd.assign_enrollment_completion_policy(%L,%L,%L,%L,1,1,%L)',:'author',:'org',:'course',:'learner',gen_random_uuid()),'55000','completion policy conflict','duplicate policy pin with a new request is rejected');
SELECT throws_ok(format('SELECT venture_cmd.assign_enrollment_completion_policy(%L,%L,%L,%L,1,2,%L)',:'author',:'org',:'course',:'learner',:'request1'),'55000','completion policy conflict','request id cannot change policy intent');
SELECT throws_ok(format('SELECT venture_cmd.assign_enrollment_completion_policy(%L,%L,%L,%L,1,9,%L)',:'author',:'org',:'course',:'learner',gen_random_uuid()),'22023','invalid completion policy version','unknown course policy cannot be assigned');
SELECT throws_ok(format('SELECT venture_cmd.assign_enrollment_completion_policy(%L,%L,%L,%L,0,1,%L)',:'learner',:'org',:'course',:'learner',gen_random_uuid()),'42501','not permitted','learner cannot assign completion policy');
SELECT throws_ok(format('SELECT venture_cmd.assign_enrollment_completion_policy(%L,%L,%L,%L,0,1,%L)',:'reviewer',:'org',:'course',:'learner',gen_random_uuid()),'42501','not permitted','grader without Course Studio author capability cannot assign completion policy');
SELECT throws_ok(format('SELECT venture_cmd.assign_enrollment_completion_policy(%L,%L,%L,%L,0,1,%L)',:'author',:'other',:'course',:'learner',gen_random_uuid()),'42501','not permitted','assignment is tenant scoped');
SELECT throws_ok(format('SELECT venture_cmd.assign_enrollment_completion_policy(%L,%L,%L,%L,0,1,%L)',:'author',:'org',:'course2',:'learner',gen_random_uuid()),'42501','not permitted','assignment requires exact course enrollment');
SELECT is((venture_cmd.student_completion_policy_assignment(:'learner',:'org',:'course')->>'assignmentVersion')::int,1,'student sees current assigned version');
SELECT is(venture_cmd.student_completion_policy_assignment(:'learner',:'org',:'course')->>'followsLatest','false','pinned learner does not follow later policy publication');
SELECT is((venture_cmd.student_completion_policy_assignment(:'learner',:'org',:'course')->'policy'->>'version')::int,1,'student-safe assignment read returns pinned snapshot');
SELECT is((venture_cmd.student_completion_policy_assignment(:'learner',:'org',:'course')->>'policyVersion')::int,1,'student-safe assignment projection exposes the selected policy version');
SELECT is(venture_cmd.completion_status_assigned(:'learner',:'org',:'course',1,1)->'evaluation'->>'eligible','true','assigned policy evaluation uses exact pinned requirements');
SELECT throws_ok(format('SELECT venture_cmd.completion_status_assigned(%L,%L,%L,2,1)',:'learner',:'org',:'course'),'P6321','completion policy changed','wrong expected policy version is rejected');
SELECT throws_ok(format('SELECT venture_cmd.issue_completion_record_assigned(%L,%L,%L,1,0)',:'learner',:'org',:'course'),'P6323','completion assignment changed','issuance requires current monotonic assignment version');
SELECT venture_cmd.issue_completion_record_assigned(:'learner',:'org',:'course',1,1) AS issued1 \gset
SELECT is((:'issued1'::jsonb->'record'->>'policyVersion')::int,1,'issuance snapshots the selected policy version');
SELECT is((venture_cmd.completion_record(:'learner',:'org',:'course',1)->>'isCurrentPolicy'),'true','record is current while its policy remains assigned');
SELECT venture_cmd.publish_completion_policy(:'author',:'org',:'course',2,gen_random_uuid(),:'rules3');
SELECT is(venture_cmd.completion_status(:'learner',:'org',:'course',1)->'evaluation'->>'eligible','true','legacy status wrapper follows the pinned policy after publication');
SELECT venture_cmd.assign_enrollment_completion_policy(:'author',:'org',:'course',:'learner',1,NULL,:'request2') AS follow \gset
SELECT is((:'follow'::jsonb->>'assignmentVersion')::int,2,'follow-latest assignment advances the version');
SELECT is(:'follow'::jsonb->>'followsLatest','true','null policy selection records follow-latest intent');
SELECT is((:'follow'::jsonb->'policy'->>'version')::int,3,'follow-latest resolves the newest policy');
SELECT is(venture_cmd.issue_completion_record_assigned(:'learner',:'org',:'course',1,1)->'record',:'issued1'::jsonb->'record','assigned issue retry returns exact issued record after reassignment');
SELECT is(venture_cmd.issue_completion_record(:'learner',:'org',:'course',1)->'record',:'issued1'::jsonb->'record','legacy issue retry returns exact old record after reassignment');
SELECT throws_ok(format('SELECT venture_cmd.issue_completion_record_assigned(%L,%L,%L,3,1)',:'learner',:'org',:'course'),'P6323','completion assignment changed','new issuance with stale assignment token remains rejected');
SELECT throws_ok(format('SELECT venture_cmd.completion_status_assigned(%L,%L,%L,1,1)',:'learner',:'org',:'course'),'P6323','completion assignment changed','stale completion status fails after reassignment');
SELECT is(venture_cmd.completion_status_assigned(:'learner',:'org',:'course',3,2)->'evaluation'->>'eligible','false','follow-latest evaluation checks the current policy');
SELECT throws_ok(format('SELECT venture_cmd.issue_completion_record(%L,%L,%L,3)',:'learner',:'org',:'course'),'P6322','requirements not satisfied','legacy issue wrapper cannot bypass effective assigned policy');
SELECT venture_cmd.assign_enrollment_completion_policy(:'author',:'org',:'course',:'learner',2,2,:'request3') AS pinned2 \gset
SELECT is((:'pinned2'::jsonb->>'assignmentVersion')::int,3,'pinning a historical course policy advances assignment version');
SELECT is(:'pinned2'::jsonb->>'followsLatest','false','explicit historical policy is pinned');
SELECT is((:'pinned2'::jsonb->'policy'->>'version')::int,2,'explicit assignment returns the requested immutable policy');
SELECT is(venture_cmd.completion_status_assigned(:'learner',:'org',:'course',2,3)->'evaluation'->>'eligible','true','assigned status accepts matching policy and assignment versions');
SELECT venture_cmd.issue_completion_record_assigned(:'learner',:'org',:'course',2,3) AS issued2 \gset
SELECT is((:'issued2'::jsonb->'record'->>'policyVersion')::int,2,'new assignment issues a distinct policy record');
SELECT is(:'issued2'::jsonb->>'isCurrentPolicy','true','pinned policy issue is current even after newer course policy publication');
SELECT is((venture_cmd.completion_record(:'learner',:'org',:'course',1)->>'isCurrentPolicy'),'false','reassignment preserves but marks older record non-current');
SELECT is((venture_cmd.completion_record(:'learner',:'org',:'course',2)->>'isCurrentPolicy'),'true','record matching selected policy is current');
SELECT is((venture_cmd.completion_policy_assignment(:'author',:'org',:'course',:'learner')->>'assignmentVersion')::int,3,'staff can inspect the current learner assignment');
SELECT throws_ok(format('SELECT venture_cmd.completion_policy_assignment(%L,%L,%L,%L)',:'reviewer',:'org',:'course',:'learner'),'42501','not permitted','grader without Course Studio author capability cannot manage assignment reads');
SELECT is(venture_cmd.staff_completion_status_assigned(:'author',:'org',:'course',:'learner',2,3)->'evaluation'->>'eligible','true','staff status evaluates the learner assigned policy');
SELECT is(venture_cmd.staff_completion_status_assigned(:'reviewer',:'org',:'course',:'learner',2,3)->'evaluation'->>'eligible','true','grader-only staff retains assigned status access');
SELECT is(venture_cmd.staff_completion_status(:'author',:'org',:'course',:'learner',2)->'evaluation'->>'eligible','true','legacy staff status wrapper follows learner assignment');
SELECT venture_cmd.staff_completion_learners(:'author',:'org',:'course',NULL,'','all') AS roster \gset
SELECT is((:'roster'::jsonb->>'currentPolicyVersion')::int,3,'staff roster retains course latest version for compatibility');
SELECT is((SELECT (value->>'assignmentVersion')::int FROM jsonb_array_elements(:'roster'::jsonb->'learners') WHERE value->>'learnerId'=:'learner'),3,'staff roster exposes per-learner assignment version');
SELECT is((SELECT (value->>'policyVersion')::int FROM jsonb_array_elements(:'roster'::jsonb->'learners') WHERE value->>'learnerId'=:'learner'),2,'staff roster exposes effective pinned policy version');
SELECT is((SELECT value->>'followsLatest' FROM jsonb_array_elements(:'roster'::jsonb->'learners') WHERE value->>'learnerId'=:'learner'),'false','staff roster distinguishes pinned policy');
SELECT is((SELECT (value->>'assignmentVersion')::int FROM jsonb_array_elements(:'roster'::jsonb->'learners') WHERE value->>'learnerId'=:'learner2'),0,'staff roster reports default assignment version zero');
SELECT is((SELECT value->>'followsLatest' FROM jsonb_array_elements(:'roster'::jsonb->'learners') WHERE value->>'learnerId'=:'learner2'),'true','staff roster distinguishes default follow-latest policy');
SELECT is((venture_cmd.assign_enrollment_completion_policy(:'author_only',:'org',:'course',:'learner2',0,1,:'request4')->>'assignmentVersion')::int,1,'Course Studio author can assign without grade permission');
SELECT throws_ok(format('SELECT venture_cmd.student_completion_policy_assignment(%L,%L,%L)',:'outsider',:'org',:'course'),'42501','not permitted','unenrolled learner cannot inspect completion assignment');
SELECT throws_ok(format('SELECT venture_cmd.completion_policy_assignment(%L,%L,%L,%L)',:'learner',:'org',:'course',:'learner'),'42501','not permitted','learner cannot inspect staff assignment projection');
RESET ROLE;
UPDATE venture_data.enrollments SET active=false WHERE org_id=:'org' AND course_id=:'course' AND person_id=:'learner';
SET LOCAL ROLE venture_gateway;
SELECT throws_ok(format('SELECT venture_cmd.student_completion_policy_assignment(%L,%L,%L)',:'learner',:'org',:'course'),'42501','not permitted','revoked enrollment hides policy assignment');
RESET ROLE;
SELECT ok(NOT has_function_privilege('anon','venture_cmd.assign_enrollment_completion_policy(uuid,uuid,uuid,uuid,integer,integer,uuid)','EXECUTE'),'anonymous cannot assign policies');
SELECT ok(NOT has_function_privilege('authenticated','venture_cmd.student_completion_policy_assignment(uuid,uuid,uuid)','EXECUTE'),'authenticated role cannot call assignment projection directly');
SELECT ok(NOT has_table_privilege('venture_gateway','venture_data.enrollment_completion_policy_assignments','SELECT'),'gateway cannot read assignment history table directly');
SELECT ok(NOT has_table_privilege('venture_gateway','venture_data.enrollment_completion_policy_assignments','INSERT'),'gateway cannot append assignments directly');
SELECT ok(NOT has_table_privilege('venture_completion','venture_data.enrollment_completion_policy_assignments','UPDATE'),'completion owner cannot rewrite assignment history');
SELECT * FROM finish();
ROLLBACK;
