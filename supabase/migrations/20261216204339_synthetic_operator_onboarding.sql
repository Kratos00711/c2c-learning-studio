BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
CREATE TABLE venture_audit.onboarding_events (
 event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 org_id uuid NOT NULL REFERENCES venture_data.organizations,
 person_id uuid NOT NULL REFERENCES venture_data.people,
 operator_name text NOT NULL,
 action text NOT NULL CHECK(action IN ('member_added','author_granted')),
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE venture_audit.onboarding_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_audit.onboarding_events FORCE ROW LEVEL SECURITY;
REVOKE ALL ON venture_audit.onboarding_events FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;
COMMENT ON TABLE venture_audit.onboarding_events IS 'venture synthetic operator onboarding 20261216204339';
COMMIT;
