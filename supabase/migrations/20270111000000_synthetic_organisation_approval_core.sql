BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;

-- Approval is deliberately separate from `active`, which continues to mean
-- suspension/reactivation. Existing synthetic organisations are grandfathered
-- as approved. No public decision command is installed in this foundation.
ALTER TABLE venture_data.organizations
  ADD COLUMN approval_state text NOT NULL DEFAULT 'approved';
-- Backfill existing organisations as approved while requiring any future
-- operator-provisioned organisation to wait for an explicit decision.
ALTER TABLE venture_data.organizations
  ALTER COLUMN approval_state SET DEFAULT 'pending';
ALTER TABLE venture_data.organizations
  ADD CONSTRAINT organizations_approval_state_check
  CHECK (approval_state IN ('pending','approved','rejected'));
GRANT SELECT(approval_state) ON venture_data.organizations TO venture_access_reader;

-- A narrowly scoped internal role owns the row-locking guard. PostgreSQL
-- requires UPDATE privilege for SELECT ... FOR SHARE, so this role receives
-- only the approval-state column permission and no login or gateway grant.
CREATE ROLE venture_approval_guard NOLOGIN NOINHERIT NOBYPASSRLS;
GRANT USAGE ON SCHEMA venture_data TO venture_approval_guard;
GRANT SELECT(org_id,approval_state),UPDATE(approval_state)
 ON venture_data.organizations TO venture_approval_guard;
CREATE POLICY organisation_approval_guard_read ON venture_data.organizations
 FOR SELECT TO venture_approval_guard USING (true);
-- Row-locking selects are subject to UPDATE RLS policy checks as well. An
-- always-false WITH CHECK allows the lock but prevents this helper role from
-- changing the approval state itself.
CREATE POLICY organisation_approval_guard_lock ON venture_data.organizations
 FOR UPDATE TO venture_approval_guard USING (true) WITH CHECK (false);

GRANT venture_approval_guard TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT USAGE,CREATE ON SCHEMA venture_cmd TO venture_approval_guard;
SET LOCAL ROLE venture_approval_guard;

-- The share lock serializes an accepted tenant command with a later admin
-- decision. Missing and non-approved organisations all fail closed.
CREATE FUNCTION venture_cmd.require_approved_org(p_org uuid) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE current_state text;
BEGIN
 SELECT organisation.approval_state INTO current_state
 FROM venture_data.organizations organisation
 WHERE organisation.org_id=p_org
 FOR SHARE;
 IF NOT FOUND OR current_state IS DISTINCT FROM 'approved' THEN
  RAISE EXCEPTION 'organisation is not approved' USING ERRCODE='42501';
 END IF;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.require_approved_org(uuid)
 FROM PUBLIC,anon,authenticated,venture_worker,venture_gateway;
COMMENT ON FUNCTION venture_cmd.require_approved_org(uuid)
 IS 'venture synthetic internal organisation approval guard 20270111000000';
RESET ROLE;

-- The guard role owns this function, so it grants execute while active. The
-- migration session is not assumed to own new functions on hosted Supabase.
SET LOCAL ROLE venture_approval_guard;
GRANT EXECUTE ON FUNCTION venture_cmd.require_approved_org(uuid)
 TO venture_access_reader,venture_author,venture_attempt_starter,venture_grader,
    venture_enroller,venture_lab_student,venture_lab_reviewer,venture_reader,
    venture_support_requester,venture_quiz_results,venture_completion,
    venture_approval_guard;
RESET ROLE;

-- Hosted migration sessions may not own the pre-existing SECURITY DEFINER
-- functions. Temporarily grant SET membership and schema CREATE, replace each
-- function while its original command-owner role is active, then revoke both.
GRANT venture_author TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT venture_enroller TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT venture_access_reader TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_author,venture_enroller,
 venture_lab_student,venture_completion,venture_access_reader;

-- Author commands share this lock/recheck point. Keep the existing actor,
-- eligibility, membership, role, and active-organisation requirements intact.
SET LOCAL ROLE venture_author;
CREATE OR REPLACE FUNCTION venture_cmd.studio_author(p_subject uuid,p_org uuid) RETURNS uuid
LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
 PERFORM venture_cmd.require_approved_org(p_org);
 SELECT person.person_id INTO actor
 FROM venture_data.people person
 JOIN venture_data.org_members member USING(person_id)
 JOIN venture_data.organizations organisation USING(org_id)
 WHERE person.auth_subject=p_subject AND person.active
   AND person.eligible_until>clock_timestamp()
   AND member.org_id=p_org AND member.active AND member.can_author
   AND organisation.active;
 RETURN actor;
END $$;

-- Replace each lifecycle helper's existing organisation row-share lock with
-- the combined lock-and-approval check. This preserves its row lock ordering
-- and the checks it performs after the advisory/lifecycle locks.
DO $$
DECLARE
  signature text;
  definition text;
  guarded text;
  signatures text[] := ARRAY[
    'venture_cmd.lock_lesson_revision_author(uuid,uuid,uuid)',
    'venture_cmd.lock_quiz_revision_author(uuid,uuid,uuid)',
    'venture_cmd.lock_lab_revision_author(uuid,uuid,uuid)',
    'venture_cmd.lock_completion_author(uuid,uuid,uuid)'
  ];
BEGIN
 FOREACH signature IN ARRAY signatures LOOP
  definition := pg_get_functiondef(signature::regprocedure);
  guarded := regexp_replace(
    definition,
    'PERFORM[[:space:]]+1[[:space:]]+FROM[[:space:]]+venture_data\.organizations[[:space:]]+WHERE[[:space:]]+org_id[[:space:]]*=[[:space:]]*p_org[[:space:]]+FOR[[:space:]]+SHARE[[:space:]]*;',
    'PERFORM venture_cmd.require_approved_org(p_org);',
    'i'
  );
  IF guarded=definition THEN
   RAISE EXCEPTION 'approval guard not installed in %',signature;
  END IF;
  EXECUTE guarded;
 END LOOP;
END $$;
RESET ROLE;

SET LOCAL ROLE venture_enroller;
DO $$
DECLARE signature text; definition text; guarded text;
 signatures text[] := ARRAY[
  'venture_cmd.lock_cohort_author(uuid,uuid,uuid,uuid)',
  'venture_cmd.lock_cohort_invitee(uuid,uuid,uuid,uuid)'
 ];
BEGIN
 FOREACH signature IN ARRAY signatures LOOP
  definition:=pg_get_functiondef(signature::regprocedure);
  guarded:=regexp_replace(definition,
   'PERFORM[[:space:]]+1[[:space:]]+FROM[[:space:]]+venture_data\.organizations[[:space:]]+WHERE[[:space:]]+org_id[[:space:]]*=[[:space:]]*p_org[[:space:]]+FOR[[:space:]]+SHARE[[:space:]]*;',
   'PERFORM venture_cmd.require_approved_org(p_org);','i');
  IF guarded=definition THEN RAISE EXCEPTION 'approval guard not installed in %',signature; END IF;
  EXECUTE guarded;
 END LOOP;
END $$;
RESET ROLE;

SET LOCAL ROLE venture_lab_student;
DO $$
DECLARE signature text; definition text; guarded text;
 signatures text[] := ARRAY[
  'venture_cmd.lock_student_lab(uuid,uuid,uuid)',
  'venture_cmd.lock_cohort_student(uuid,uuid,uuid,uuid)',
  'venture_cmd.lock_student_lab_history(uuid,uuid)'
 ];
BEGIN
 FOREACH signature IN ARRAY signatures LOOP
  definition:=pg_get_functiondef(signature::regprocedure);
  guarded:=regexp_replace(definition,
   'PERFORM[[:space:]]+1[[:space:]]+FROM[[:space:]]+venture_data\.organizations[[:space:]]+WHERE[[:space:]]+org_id[[:space:]]*=[[:space:]]*p_org[[:space:]]+FOR[[:space:]]+SHARE[[:space:]]*;',
   'PERFORM venture_cmd.require_approved_org(p_org);','i');
  IF guarded=definition THEN RAISE EXCEPTION 'approval guard not installed in %',signature; END IF;
  EXECUTE guarded;
 END LOOP;
END $$;
RESET ROLE;

SET LOCAL ROLE venture_completion;
DO $$
DECLARE signature text; definition text; guarded text;
 signatures text[] := ARRAY[
  'venture_cmd.lock_completion_student(uuid,uuid,uuid)',
  'venture_cmd.lock_completion_staff(uuid,uuid,uuid,uuid)',
  'venture_cmd.lock_completion_assignment_author(uuid,uuid,uuid,uuid)'
 ];
BEGIN
 FOREACH signature IN ARRAY signatures LOOP
  definition:=pg_get_functiondef(signature::regprocedure);
  guarded:=regexp_replace(definition,
   'PERFORM[[:space:]]+1[[:space:]]+FROM[[:space:]]+venture_data\.organizations[[:space:]]+WHERE[[:space:]]+org_id[[:space:]]*=[[:space:]]*p_org[[:space:]]+FOR[[:space:]]+SHARE[[:space:]]*;',
   'PERFORM venture_cmd.require_approved_org(p_org);','i');
  IF guarded=definition THEN RAISE EXCEPTION 'approval guard not installed in %',signature; END IF;
  EXECUTE guarded;
 END LOOP;
END $$;
RESET ROLE;

-- Workspace discovery is read-only. Pending/rejected organisations do not
-- appear in the picker; the handshake independently checks the same state.
SET LOCAL ROLE venture_access_reader;
DO $$
DECLARE
 signature text;
 definition text;
 guarded text;
 old_term text;
 new_term text;
 signatures text[] := ARRAY[
  'venture_cmd.has_workspace_access(uuid,text,uuid)',
  'venture_cmd.list_workspaces(uuid,text)',
  'venture_cmd.list_workspaces_page(uuid,text,uuid)'
 ];
BEGIN
 FOREACH signature IN ARRAY signatures LOOP
  definition := pg_get_functiondef(signature::regprocedure);
  IF signature='venture_cmd.list_workspaces_page(uuid,text,uuid)' THEN
   old_term := 'o.active';
   new_term := 'o.active AND o.approval_state=''approved''';
  ELSE
   old_term := 'org.active';
   new_term := 'org.active AND org.approval_state=''approved''';
  END IF;
  guarded := replace(definition,old_term,new_term);
  IF guarded=definition THEN
   RAISE EXCEPTION 'workspace approval filter not installed in %',signature;
  END IF;
  EXECUTE guarded;
 END LOOP;
END $$;
RESET ROLE;

REVOKE CREATE ON SCHEMA venture_cmd FROM venture_author,venture_enroller,
 venture_lab_student,venture_completion,venture_access_reader;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_approval_guard;
GRANT venture_author,venture_enroller,venture_lab_student TO CURRENT_USER
 WITH INHERIT FALSE,SET FALSE;
GRANT venture_approval_guard TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
GRANT venture_access_reader TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
COMMIT;
