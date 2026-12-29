-- Disposable development reference. Apply after 001 and 002.
BEGIN;
CREATE ROLE venture_access_reader NOLOGIN NOINHERIT NOBYPASSRLS;
CREATE TABLE venture_data.platform_admins (
  person_id uuid PRIMARY KEY REFERENCES venture_data.people,
  active boolean NOT NULL DEFAULT true
);
ALTER TABLE venture_data.platform_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_data.platform_admins FORCE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA venture_data TO venture_access_reader;
GRANT SELECT(person_id,auth_subject,active,eligible_until) ON venture_data.people TO venture_access_reader;
GRANT SELECT(org_id,active) ON venture_data.organizations TO venture_access_reader;
GRANT SELECT(org_id,person_id,active) ON venture_data.enrollments,venture_data.org_members TO venture_access_reader;
GRANT SELECT(person_id,active) ON venture_data.platform_admins TO venture_access_reader;
CREATE POLICY workspace_read ON venture_data.people FOR SELECT TO venture_access_reader USING (true);
CREATE POLICY workspace_read ON venture_data.organizations FOR SELECT TO venture_access_reader USING (true);
CREATE POLICY workspace_read ON venture_data.enrollments FOR SELECT TO venture_access_reader USING (true);
CREATE POLICY workspace_read ON venture_data.org_members FOR SELECT TO venture_access_reader USING (true);
CREATE POLICY workspace_read ON venture_data.platform_admins FOR SELECT TO venture_access_reader USING (true);

-- One scoped decision per request. Admin does not inherit tenant permissions.
CREATE FUNCTION venture_cmd.has_workspace_access(p_subject uuid,p_workspace text,p_org uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM venture_data.people AS person
    WHERE person.auth_subject=p_subject AND person.active
      AND person.eligible_until>statement_timestamp()
      AND CASE p_workspace
        WHEN 'admin' THEN p_org IS NULL AND EXISTS (
          SELECT 1 FROM venture_data.platform_admins AS admin
          WHERE admin.person_id=person.person_id AND admin.active
        )
        WHEN 'organisation' THEN EXISTS (
          SELECT 1 FROM venture_data.org_members AS member
          JOIN venture_data.organizations AS org USING (org_id)
          WHERE member.person_id=person.person_id AND member.org_id=p_org
            AND member.active AND org.active
        )
        WHEN 'student' THEN EXISTS (
          SELECT 1 FROM venture_data.enrollments AS enrollment
          JOIN venture_data.organizations AS org USING (org_id)
          WHERE enrollment.person_id=person.person_id AND enrollment.org_id=p_org
            AND enrollment.active AND org.active
        )
        ELSE false
      END
  );
$$;
GRANT USAGE,CREATE ON SCHEMA venture_cmd TO venture_access_reader;
ALTER FUNCTION venture_cmd.has_workspace_access(uuid,text,uuid) OWNER TO venture_access_reader;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_access_reader;
REVOKE ALL ON FUNCTION venture_cmd.has_workspace_access(uuid,text,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.has_workspace_access(uuid,text,uuid) TO venture_gateway;
COMMIT;
