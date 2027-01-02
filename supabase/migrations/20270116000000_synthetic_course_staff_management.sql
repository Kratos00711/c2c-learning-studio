BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;

ALTER TABLE venture_data.courses
 ADD COLUMN staff_roster_version integer NOT NULL DEFAULT 1 CHECK(staff_roster_version>0);
ALTER TABLE venture_data.course_staff
 ADD COLUMN can_manage_staff boolean NOT NULL DEFAULT false;

-- Existing course authors retain team-management access. Their current course
-- assignment is the only trustworthy ownership evidence in this model.
UPDATE venture_data.course_staff SET can_manage_staff=true;

CREATE TABLE venture_audit.course_staff_events(
 org_id uuid NOT NULL,
 course_id uuid NOT NULL,
 event_id uuid NOT NULL DEFAULT gen_random_uuid(),
 request_id uuid NOT NULL,
 actor_person_id uuid NOT NULL REFERENCES venture_data.people(person_id),
 target_person_id uuid NOT NULL REFERENCES venture_data.people(person_id),
 action text NOT NULL CHECK(action IN ('add','remove','set_grade','set_manager')),
 old_can_grade boolean,
 new_can_grade boolean,
 old_can_manage_staff boolean,
 new_can_manage_staff boolean,
 roster_version integer NOT NULL CHECK(roster_version>0),
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(org_id,course_id,event_id),
 UNIQUE(org_id,request_id),
 FOREIGN KEY(org_id,course_id) REFERENCES venture_data.courses(org_id,course_id)
);
ALTER TABLE venture_audit.course_staff_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_audit.course_staff_events FORCE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA venture_audit TO venture_author;
GRANT SELECT,INSERT ON venture_audit.course_staff_events TO venture_author;
CREATE POLICY course_staff_event_select ON venture_audit.course_staff_events
 FOR SELECT TO venture_author USING(true);
CREATE POLICY course_staff_event_insert ON venture_audit.course_staff_events
 FOR INSERT TO venture_author WITH CHECK(true);
COMMENT ON TABLE venture_audit.course_staff_events IS
 'venture synthetic append-only course staff permission history 20270116000000';

GRANT UPDATE(staff_roster_version) ON venture_data.courses TO venture_author;
GRANT UPDATE(can_manage_staff),DELETE ON venture_data.course_staff TO venture_author;
CREATE POLICY course_staff_version_update ON venture_data.courses
 FOR UPDATE TO venture_author USING(true) WITH CHECK(true);
CREATE POLICY course_staff_manager_update ON venture_data.course_staff
 FOR UPDATE TO venture_author USING(true) WITH CHECK(true);
CREATE POLICY course_staff_manager_delete ON venture_data.course_staff
 FOR DELETE TO venture_author USING(true);

GRANT venture_author TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_author;
SET LOCAL ROLE venture_author;

CREATE OR REPLACE FUNCTION venture_cmd.create_course(p_subject uuid,p_org uuid,p_title text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; course uuid:=gen_random_uuid();
BEGIN
 actor:=venture_cmd.studio_author(p_subject,p_org);
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM venture_data.people WHERE person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.org_members WHERE org_id=p_org AND person_id=actor FOR SHARE;
 actor:=venture_cmd.studio_author(p_subject,p_org);
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 IF p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 120 THEN
  RAISE EXCEPTION 'invalid course' USING ERRCODE='22023';
 END IF;
 INSERT INTO venture_data.courses(org_id,course_id,title) VALUES(p_org,course,btrim(p_title));
 INSERT INTO venture_data.course_staff(org_id,course_id,person_id,can_manage_staff)
 VALUES(p_org,course,actor,true);
 RETURN course;
END $$;
ALTER FUNCTION venture_cmd.create_course(uuid,uuid,text) OWNER TO venture_author;

CREATE FUNCTION venture_cmd.course_staff_actor(
 p_subject uuid,p_org uuid,p_course uuid,p_require_manager boolean
) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; allowed boolean;
BEGIN
 actor:=venture_cmd.studio_author(p_subject,p_org);
 IF actor IS NULL THEN RETURN NULL; END IF;
 PERFORM 1 FROM venture_data.people WHERE person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.org_members WHERE org_id=p_org AND person_id=actor FOR SHARE;
 actor:=venture_cmd.studio_author(p_subject,p_org);
 IF actor IS NULL THEN RETURN NULL; END IF;
 PERFORM 1 FROM venture_data.courses WHERE org_id=p_org AND course_id=p_course FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT staff.can_manage_staff INTO allowed FROM venture_data.course_staff staff
  WHERE staff.org_id=p_org AND staff.course_id=p_course AND staff.person_id=actor FOR SHARE;
 IF NOT FOUND OR (p_require_manager AND NOT allowed) THEN RETURN NULL; END IF;
 RETURN actor;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.course_staff_actor(uuid,uuid,uuid,boolean)
 FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;

CREATE FUNCTION venture_cmd.course_staff_page(
 p_subject uuid,p_org uuid,p_course uuid,p_after_person uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; result jsonb; current_version integer; actor_manager boolean;
BEGIN
 actor:=venture_cmd.course_staff_actor(p_subject,p_org,p_course,false);
 IF actor IS NULL THEN
  RAISE EXCEPTION 'not permitted' USING ERRCODE='42501';
 END IF;
 SELECT staff_roster_version INTO current_version FROM venture_data.courses
  WHERE org_id=p_org AND course_id=p_course FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'course unavailable' USING ERRCODE='42501'; END IF;
 SELECT can_manage_staff INTO actor_manager FROM venture_data.course_staff
  WHERE org_id=p_org AND course_id=p_course AND person_id=actor;
 WITH bounded AS MATERIALIZED(
  SELECT staff.person_id,staff.can_grade,staff.can_manage_staff,
   person.active,person.eligible_until>clock_timestamp() AS eligible,member.active AS membership_active
  FROM venture_data.course_staff staff
  JOIN venture_data.people person ON person.person_id=staff.person_id
  JOIN venture_data.org_members member ON (member.org_id,member.person_id)=(staff.org_id,staff.person_id)
  WHERE staff.org_id=p_org AND staff.course_id=p_course
   AND (p_after_person IS NULL OR staff.person_id>p_after_person)
  ORDER BY staff.person_id LIMIT 26
 ), page AS (
  SELECT *,row_number() OVER(ORDER BY person_id) AS position FROM bounded
 )
 SELECT jsonb_build_object(
  'version',current_version,
  'actorCanManageStaff',coalesce(actor_manager,false),
  'members',coalesce(jsonb_agg(jsonb_build_object('personId',person_id,'canGrade',can_grade,
    'canManageStaff',can_manage_staff,'active',active,'eligible',eligible,
    'membershipActive',membership_active) ORDER BY person_id) FILTER(WHERE position<=25),'[]'::jsonb),
  'nextAfter',CASE WHEN count(*)>25 THEN (SELECT person_id FROM page WHERE position=25) ELSE NULL END
 ) INTO result FROM page;
 RETURN coalesce(result,jsonb_build_object('version',1,'members','[]'::jsonb,'nextAfter',NULL));
END $$;

CREATE FUNCTION venture_cmd.course_staff_candidate_page(
 p_subject uuid,p_org uuid,p_course uuid,p_after_person uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; result jsonb;
BEGIN
 actor:=venture_cmd.course_staff_actor(p_subject,p_org,p_course,true);
 IF actor IS NULL THEN
  RAISE EXCEPTION 'not permitted' USING ERRCODE='42501';
 END IF;
 WITH bounded AS MATERIALIZED(
  SELECT person.person_id
  FROM venture_data.people person
  JOIN venture_data.org_members member ON member.person_id=person.person_id
  JOIN venture_data.organizations organisation ON organisation.org_id=member.org_id
  WHERE member.org_id=p_org AND member.active AND member.can_author
   AND person.active AND person.eligible_until>clock_timestamp() AND organisation.active
   AND NOT EXISTS(SELECT 1 FROM venture_data.course_staff assigned
     WHERE assigned.org_id=p_org AND assigned.course_id=p_course AND assigned.person_id=person.person_id)
   AND (p_after_person IS NULL OR person.person_id>p_after_person)
  ORDER BY person.person_id LIMIT 26
 ), page AS (
  SELECT person_id,row_number() OVER(ORDER BY person_id) AS position FROM bounded
 )
 SELECT jsonb_build_object(
  'members',coalesce(jsonb_agg(jsonb_build_object('personId',person_id) ORDER BY person_id)
     FILTER(WHERE position<=25),'[]'::jsonb),
  'nextAfter',CASE WHEN count(*)>25 THEN (SELECT person_id FROM page WHERE position=25) ELSE NULL END
 ) INTO result FROM page;
 RETURN result;
END $$;

CREATE FUNCTION venture_cmd.course_staff_history_page(
 p_subject uuid,p_org uuid,p_course uuid,p_after_at timestamptz,p_after_event uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; result jsonb;
BEGIN
 IF (p_after_at IS NULL)<>(p_after_event IS NULL) THEN
  RAISE EXCEPTION 'invalid course staff history cursor' USING ERRCODE='22023';
 END IF;
 actor:=venture_cmd.course_staff_actor(p_subject,p_org,p_course,false);
 IF actor IS NULL THEN
  RAISE EXCEPTION 'not permitted' USING ERRCODE='42501';
 END IF;
 WITH bounded AS MATERIALIZED(
  SELECT event_id,request_id,actor_person_id,target_person_id,action,old_can_grade,
   new_can_grade,old_can_manage_staff,new_can_manage_staff,roster_version,occurred_at
  FROM venture_audit.course_staff_events
  WHERE org_id=p_org AND course_id=p_course
   AND (p_after_at IS NULL OR (occurred_at,event_id)<(p_after_at,p_after_event))
  ORDER BY occurred_at DESC,event_id DESC LIMIT 26
 ), page AS (
  SELECT *,row_number() OVER(ORDER BY occurred_at DESC,event_id DESC) AS position FROM bounded
 )
 SELECT jsonb_build_object(
  'events',coalesce(jsonb_agg(jsonb_build_object('eventId',event_id,'requestId',request_id,
   'actorPersonId',actor_person_id,'targetPersonId',target_person_id,'action',action,
   'oldCanGrade',old_can_grade,'newCanGrade',new_can_grade,
   'oldCanManageStaff',old_can_manage_staff,'newCanManageStaff',new_can_manage_staff,
   'version',roster_version,'occurredAt',occurred_at) ORDER BY position) FILTER(WHERE position<=25),'[]'::jsonb),
  'nextAfter',CASE WHEN count(*)>25 THEN (SELECT jsonb_build_object(
    'occurredAt',to_char(occurred_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    'eventId',event_id) FROM page WHERE position=25) ELSE NULL END
 ) INTO result FROM page;
 RETURN result;
END $$;

CREATE FUNCTION venture_cmd.manage_course_staff(
 p_subject uuid,p_org uuid,p_course uuid,p_expected_version integer,
 p_request_id uuid,p_action text,p_target uuid,p_value boolean
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; version_now integer; prior venture_audit.course_staff_events%ROWTYPE;
        target_row venture_data.course_staff%ROWTYPE; next_grade boolean; next_manager boolean;
BEGIN
 IF p_expected_version IS NULL OR p_expected_version<1 OR p_request_id IS NULL OR p_target IS NULL
  OR p_action IS NULL OR p_action NOT IN ('add','remove','set_grade','set_manager')
  OR (p_action IN ('add','remove') AND p_value IS NOT NULL)
  OR (p_action IN ('set_grade','set_manager') AND p_value IS NULL) THEN
  RAISE EXCEPTION 'invalid course staff change' USING ERRCODE='22023';
 END IF;
 actor:=venture_cmd.studio_author(p_subject,p_org);
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM venture_data.people WHERE person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.org_members WHERE org_id=p_org AND person_id=actor FOR SHARE;
 actor:=venture_cmd.studio_author(p_subject,p_org);
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 SELECT course.staff_roster_version INTO version_now
 FROM venture_data.courses course WHERE course.org_id=p_org AND course.course_id=p_course FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'course unavailable' USING ERRCODE='42501'; END IF;
 SELECT staff.can_manage_staff INTO next_manager FROM venture_data.course_staff staff
  WHERE staff.org_id=p_org AND staff.course_id=p_course AND staff.person_id=actor FOR SHARE;
 IF NOT FOUND OR NOT coalesce(next_manager,false) THEN
  RAISE EXCEPTION 'course manager required' USING ERRCODE='42501';
 END IF;

 SELECT * INTO prior FROM venture_audit.course_staff_events
  WHERE org_id=p_org AND request_id=p_request_id;
 IF FOUND THEN
  IF prior.course_id<>p_course OR prior.actor_person_id<>actor OR prior.action<>p_action
    OR prior.target_person_id<>p_target
    OR (p_action='set_grade' AND prior.new_can_grade IS DISTINCT FROM p_value)
    OR (p_action='set_manager' AND prior.new_can_manage_staff IS DISTINCT FROM p_value) THEN
   RAISE EXCEPTION 'request id reused with changed course staff command' USING ERRCODE='23505';
  END IF;
  RETURN jsonb_build_object('version',prior.roster_version,'replayed',true);
 END IF;
 IF version_now<>p_expected_version THEN
  RAISE EXCEPTION 'course staff roster changed' USING ERRCODE='55000';
 END IF;

 IF p_action='add' THEN
  IF NOT EXISTS(SELECT 1 FROM venture_data.people person
      JOIN venture_data.org_members member ON member.person_id=person.person_id
      JOIN venture_data.organizations organisation ON organisation.org_id=member.org_id
      WHERE person.person_id=p_target AND person.active AND person.eligible_until>clock_timestamp()
       AND member.org_id=p_org AND member.active AND member.can_author AND organisation.active
       AND organisation.approval_state='approved') THEN
   RAISE EXCEPTION 'eligible organisation author required' USING ERRCODE='42501';
  END IF;
  PERFORM 1 FROM venture_data.people WHERE person_id=p_target FOR SHARE;
  PERFORM 1 FROM venture_data.org_members WHERE org_id=p_org AND person_id=p_target FOR SHARE;
  IF NOT EXISTS(SELECT 1 FROM venture_data.people person
      JOIN venture_data.org_members member ON member.person_id=person.person_id
      JOIN venture_data.organizations organisation ON organisation.org_id=member.org_id
      WHERE person.person_id=p_target AND person.active AND person.eligible_until>clock_timestamp()
       AND member.org_id=p_org AND member.active AND member.can_author AND organisation.active
       AND organisation.approval_state='approved') THEN
   RAISE EXCEPTION 'eligible organisation author required' USING ERRCODE='42501';
  END IF;
  IF EXISTS(SELECT 1 FROM venture_data.course_staff WHERE org_id=p_org AND course_id=p_course AND person_id=p_target) THEN
   RAISE EXCEPTION 'author already assigned' USING ERRCODE='55000';
  END IF;
  INSERT INTO venture_data.course_staff(org_id,course_id,person_id,can_grade,can_manage_staff)
   VALUES(p_org,p_course,p_target,false,false);
  next_grade:=false; next_manager:=false;
 ELSIF p_action='remove' THEN
  SELECT * INTO target_row FROM venture_data.course_staff
   WHERE org_id=p_org AND course_id=p_course AND person_id=p_target FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'course author unavailable' USING ERRCODE='55000'; END IF;
  IF (SELECT count(*) FROM venture_data.course_staff WHERE org_id=p_org AND course_id=p_course)<=1 THEN
   RAISE EXCEPTION 'cannot remove the last course author' USING ERRCODE='55000';
  END IF;
  IF target_row.can_manage_staff AND (SELECT count(*) FROM venture_data.course_staff
       WHERE org_id=p_org AND course_id=p_course AND can_manage_staff)<=1 THEN
   RAISE EXCEPTION 'cannot remove the last course manager' USING ERRCODE='55000';
  END IF;
  DELETE FROM venture_data.course_staff WHERE org_id=p_org AND course_id=p_course AND person_id=p_target;
  next_grade:=NULL; next_manager:=NULL;
 ELSE
  SELECT * INTO target_row FROM venture_data.course_staff
   WHERE org_id=p_org AND course_id=p_course AND person_id=p_target FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'course author unavailable' USING ERRCODE='55000'; END IF;
  next_grade:=target_row.can_grade; next_manager:=target_row.can_manage_staff;
  IF p_action='set_grade' THEN
   IF target_row.can_grade=p_value THEN RAISE EXCEPTION 'permission already has requested value' USING ERRCODE='55000'; END IF;
   next_grade:=p_value;
   UPDATE venture_data.course_staff SET can_grade=p_value
    WHERE org_id=p_org AND course_id=p_course AND person_id=p_target;
  ELSE
   IF target_row.can_manage_staff=p_value THEN RAISE EXCEPTION 'permission already has requested value' USING ERRCODE='55000'; END IF;
   IF NOT p_value AND (SELECT count(*) FROM venture_data.course_staff
       WHERE org_id=p_org AND course_id=p_course AND can_manage_staff)<=1 THEN
    RAISE EXCEPTION 'cannot demote the last course manager' USING ERRCODE='55000';
   END IF;
   next_manager:=p_value;
   UPDATE venture_data.course_staff SET can_manage_staff=p_value
    WHERE org_id=p_org AND course_id=p_course AND person_id=p_target;
  END IF;
 END IF;

 version_now:=version_now+1;
 UPDATE venture_data.courses SET staff_roster_version=version_now WHERE org_id=p_org AND course_id=p_course;
 INSERT INTO venture_audit.course_staff_events(org_id,course_id,request_id,actor_person_id,target_person_id,
  action,old_can_grade,new_can_grade,old_can_manage_staff,new_can_manage_staff,roster_version)
 VALUES(p_org,p_course,p_request_id,actor,p_target,p_action,
  CASE WHEN p_action='add' THEN NULL ELSE target_row.can_grade END,next_grade,
  CASE WHEN p_action='add' THEN NULL ELSE target_row.can_manage_staff END,next_manager,version_now);
 RETURN jsonb_build_object('version',version_now,'replayed',false);
END $$;

REVOKE ALL ON FUNCTION venture_cmd.course_staff_page(uuid,uuid,uuid,uuid),
 venture_cmd.course_staff_candidate_page(uuid,uuid,uuid,uuid),
 venture_cmd.course_staff_history_page(uuid,uuid,uuid,timestamptz,uuid),
 venture_cmd.manage_course_staff(uuid,uuid,uuid,integer,uuid,text,uuid,boolean)
 FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.course_staff_page(uuid,uuid,uuid,uuid),
 venture_cmd.course_staff_candidate_page(uuid,uuid,uuid,uuid),
 venture_cmd.course_staff_history_page(uuid,uuid,uuid,timestamptz,uuid),
 venture_cmd.manage_course_staff(uuid,uuid,uuid,integer,uuid,text,uuid,boolean) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.course_staff_page(uuid,uuid,uuid,uuid) IS
 'venture synthetic private course staff roster page 20270116000000';
COMMENT ON FUNCTION venture_cmd.course_staff_candidate_page(uuid,uuid,uuid,uuid) IS
 'venture synthetic eligible author candidate page 20270116000000';
COMMENT ON FUNCTION venture_cmd.course_staff_history_page(uuid,uuid,uuid,timestamptz,uuid) IS
 'venture synthetic append only course staff history page 20270116000000';
COMMENT ON FUNCTION venture_cmd.manage_course_staff(uuid,uuid,uuid,integer,uuid,text,uuid,boolean) IS
 'venture synthetic versioned course staff manager command 20270116000000';
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_author;
GRANT venture_author TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
COMMIT;
