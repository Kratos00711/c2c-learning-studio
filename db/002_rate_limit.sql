-- Disposable development reference; apply after 001. Fixed-window limits,
-- shared across gateway instances. No per-IP collection or arbitrary keys.
BEGIN;
CREATE ROLE venture_limiter NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE SCHEMA venture_limits;
REVOKE ALL ON SCHEMA venture_limits FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;
CREATE TABLE venture_limits.buckets (
  route text NOT NULL CHECK (route IN ('preauth','read','submit')),
  subject uuid NOT NULL,
  window_start timestamptz NOT NULL,
  hits integer NOT NULL CHECK(hits BETWEEN 1 AND 120),
  PRIMARY KEY(route,subject)
);
ALTER TABLE venture_limits.buckets ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_limits.buckets FORCE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA venture_limits TO venture_limiter;
GRANT SELECT,INSERT,UPDATE ON venture_limits.buckets TO venture_limiter;
CREATE POLICY limiter_only ON venture_limits.buckets TO venture_limiter USING(true) WITH CHECK(true);
CREATE FUNCTION venture_cmd.take_budget(p_route text,p_subject uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE bucket_id uuid; cap integer; start_at timestamptz; accepted boolean;
BEGIN
  IF p_route IS NULL OR p_route NOT IN ('preauth','read','submit') THEN
    RAISE EXCEPTION 'invalid route' USING ERRCODE='22023';
  END IF;
  IF p_route='preauth' THEN
    IF p_subject IS NOT NULL THEN RAISE EXCEPTION 'invalid subject' USING ERRCODE='22023'; END IF;
    bucket_id := '00000000-0000-0000-0000-000000000000'; cap := 120;
  ELSE
    -- No arbitrary identities can create bucket rows. Existence only, not authorization.
    IF p_subject IS NULL OR NOT EXISTS(SELECT 1 FROM venture_data.people p WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()) THEN RETURN false; END IF;
    bucket_id := p_subject; cap := CASE p_route WHEN 'read' THEN 60 ELSE 5 END;
  END IF;
  start_at := date_trunc('minute',clock_timestamp());
  INSERT INTO venture_limits.buckets AS b(route,subject,window_start,hits)
  VALUES(p_route,bucket_id,start_at,1)
  ON CONFLICT(route,subject) DO UPDATE
    SET window_start=excluded.window_start,
        hits=CASE WHEN b.window_start<excluded.window_start THEN 1 ELSE b.hits+1 END
    WHERE b.window_start<excluded.window_start OR (b.window_start=excluded.window_start AND b.hits<cap)
  RETURNING true INTO accepted;
  RETURN coalesce(accepted,false);
END $$;
GRANT USAGE ON SCHEMA venture_data TO venture_limiter;
GRANT SELECT(auth_subject,active,eligible_until) ON venture_data.people TO venture_limiter;
CREATE POLICY limiter_subject ON venture_data.people FOR SELECT TO venture_limiter USING(true);
GRANT USAGE,CREATE ON SCHEMA venture_cmd TO venture_limiter;
ALTER FUNCTION venture_cmd.take_budget(text,uuid) OWNER TO venture_limiter;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_limiter;
REVOKE ALL ON FUNCTION venture_cmd.take_budget(text,uuid) FROM PUBLIC,anon,authenticated,venture_worker,venture_gateway;
GRANT EXECUTE ON FUNCTION venture_cmd.take_budget(text,uuid) TO venture_gateway;
COMMIT;
