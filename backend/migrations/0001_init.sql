-- HeavyOps schema. Runs as the owner. The API connects as heavyops_app, which owns nothing and cannot bypass RLS.
--
-- Rules every table here follows:
--   1. A tenant table has tenant_id, RLS enabled AND forced, and one policy keyed on app.tenant_id.
--      nullif() turns an unset or empty setting into null, and null matches no row, so a missing tenant sees nothing.
--   2. Foreign keys carry tenant_id. Postgres checks foreign keys without RLS, so a plain id key could point across tenants.
--   3. Append-only tables get no UPDATE or DELETE grant, plus a trigger that also stops the owner.

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'heavyops_app') THEN
    CREATE ROLE heavyops_app NOLOGIN NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
  -- Used through SET LOCAL ROLE while saving AI output. It can insert proposals and briefings and nothing else.
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'heavyops_ai') THEN
    CREATE ROLE heavyops_ai NOLOGIN NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.roleid JOIN pg_roles u ON u.oid = m.member
    WHERE r.rolname = 'heavyops_ai' AND u.rolname = 'heavyops_app'
  ) THEN
    GRANT heavyops_ai TO heavyops_app;
  END IF;
END $$;

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO heavyops_app, heavyops_ai;

CREATE TABLE tenants (
  id text PRIMARY KEY CHECK (id ~ '^[a-z0-9][a-z0-9-]{1,40}$'),
  name text NOT NULL,
  timezone text NOT NULL DEFAULT 'America/Phoenix',
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  tenant_id text NOT NULL REFERENCES tenants (id),
  id text NOT NULL,
  email text NOT NULL,
  name text NOT NULL,
  title text NOT NULL DEFAULT '',
  employee_id text NOT NULL DEFAULT '',
  password_hash text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);
CREATE UNIQUE INDEX users_email ON users (tenant_id, lower(email)) WHERE email <> '';

CREATE TABLE memberships (
  tenant_id text NOT NULL,
  user_id text NOT NULL,
  role text NOT NULL CHECK (role IN ('Day Worker', 'Site Boss', 'Superintendent', 'Project Manager', 'Admin')),
  active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id)
);

CREATE TABLE refresh_sessions (
  tenant_id text NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id text NOT NULL,
  family_id uuid NOT NULL,
  token_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  revoked_at timestamptz,
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, token_hash),
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id)
);
CREATE INDEX refresh_family ON refresh_sessions (tenant_id, family_id);
CREATE INDEX refresh_user ON refresh_sessions (tenant_id, user_id);

-- One row per tenant. Locking it makes commit order equal version order, so ?since= never skips a change.
CREATE TABLE workspace_heads (
  tenant_id text PRIMARY KEY REFERENCES tenants (id),
  version bigint NOT NULL DEFAULT 0
);

CREATE TABLE workspace_records (
  tenant_id text NOT NULL REFERENCES tenants (id),
  collection text NOT NULL,
  id text NOT NULL,
  value jsonb NOT NULL,
  version bigint NOT NULL,
  created_by text NOT NULL,
  updated_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted boolean NOT NULL DEFAULT false,
  PRIMARY KEY (tenant_id, collection, id)
);
CREATE INDEX workspace_since ON workspace_records (tenant_id, version);

-- One person's shift. Personnel location can exist only while one of these is open. The database checks that itself,
-- in location_needs_open_shift(), so a bug in the API cannot store a position for somebody who has gone home.
CREATE TABLE shifts (
  tenant_id text NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id text NOT NULL,
  employee_id text NOT NULL CHECK (employee_id <> ''),
  job_id text NOT NULL,
  clock_in timestamptz NOT NULL DEFAULT now(),
  clock_out timestamptz,
  consent_at timestamptz,
  -- The policy the person agreed to at clock-in. A later policy change does not widen it.
  mode text NOT NULL CHECK (mode IN ('geofence-ping', 'active-breadcrumbs', 'fleet-only')),
  inside_site boolean,
  in_latitude double precision, in_longitude double precision, in_accuracy_m double precision, in_captured_at timestamptz, in_source text,
  out_latitude double precision, out_longitude double precision, out_accuracy_m double precision, out_captured_at timestamptz, out_source text,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id),
  CHECK (clock_out IS NULL OR clock_out >= clock_in),
  CHECK (in_latitude BETWEEN -90 AND 90 AND in_longitude BETWEEN -180 AND 180 AND in_accuracy_m BETWEEN 0 AND 100000),
  CHECK (out_latitude BETWEEN -90 AND 90 AND out_longitude BETWEEN -180 AND 180 AND out_accuracy_m BETWEEN 0 AND 100000),
  CHECK ((in_latitude IS NULL) = (in_longitude IS NULL) AND (out_latitude IS NULL) = (out_longitude IS NULL)),
  CHECK ((in_latitude IS NULL AND out_latitude IS NULL) OR (consent_at IS NOT NULL AND mode <> 'fleet-only'))
);
CREATE UNIQUE INDEX one_open_shift ON shifts (tenant_id, employee_id) WHERE clock_out IS NULL;
CREATE INDEX shifts_clock_in ON shifts (tenant_id, clock_in DESC);

CREATE TABLE shift_breadcrumbs (
  tenant_id text NOT NULL,
  shift_id uuid NOT NULL,
  captured_at timestamptz NOT NULL,
  latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  accuracy_m double precision NOT NULL CHECK (accuracy_m BETWEEN 0 AND 100000),
  source text NOT NULL,
  PRIMARY KEY (tenant_id, shift_id, captured_at),
  FOREIGN KEY (tenant_id, shift_id) REFERENCES shifts (tenant_id, id)
);

-- Where a flag, voice note, or attachment record was captured. The record's own jsonb never holds a position.
CREATE TABLE capture_locations (
  tenant_id text NOT NULL,
  collection text NOT NULL CHECK (collection IN ('flags', 'voiceLog', 'attachments')),
  record_id text NOT NULL,
  shift_id uuid NOT NULL,
  captured_at timestamptz NOT NULL,
  latitude double precision CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision CHECK (longitude BETWEEN -180 AND 180),
  accuracy_m double precision CHECK (accuracy_m BETWEEN 0 AND 100000),
  source text NOT NULL,
  PRIMARY KEY (tenant_id, collection, record_id),
  FOREIGN KEY (tenant_id, collection, record_id) REFERENCES workspace_records (tenant_id, collection, id),
  FOREIGN KEY (tenant_id, shift_id) REFERENCES shifts (tenant_id, id)
);

-- What was promised at upload time. The outcome of the check is appended to evidence_events, so this row never changes.
CREATE TABLE evidence (
  tenant_id text NOT NULL REFERENCES tenants (id),
  id uuid NOT NULL,
  object_key text NOT NULL,
  name text NOT NULL,
  mime text NOT NULL,
  kind text NOT NULL,
  bytes bigint NOT NULL CHECK (bytes > 0),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  links jsonb NOT NULL,
  captured_at timestamptz NOT NULL,
  -- Sent by the app beside the file. Never read from EXIF and never written into the file.
  latitude double precision CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision CHECK (longitude BETWEEN -180 AND 180),
  accuracy_m double precision CHECK (accuracy_m BETWEEN 0 AND 100000),
  shift_id uuid,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  UNIQUE (object_key),
  FOREIGN KEY (tenant_id, shift_id) REFERENCES shifts (tenant_id, id),
  CHECK ((latitude IS NULL) = (longitude IS NULL) AND (latitude IS NULL) = (accuracy_m IS NULL)),
  CHECK (starts_with(object_key, 't/' || tenant_id || '/'))
);

CREATE TABLE evidence_events (
  tenant_id text NOT NULL,
  id bigint GENERATED ALWAYS AS IDENTITY,
  evidence_id uuid NOT NULL,
  status text NOT NULL CHECK (status IN ('ready', 'rejected', 'scanning')),
  reason text NOT NULL DEFAULT '',
  sha256 text NOT NULL DEFAULT '',
  bytes bigint NOT NULL DEFAULT 0,
  scanner text NOT NULL DEFAULT '',
  -- True when a copy without metadata was written for ?variant=client.
  client_copy boolean NOT NULL DEFAULT false,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, evidence_id) REFERENCES evidence (tenant_id, id)
);
CREATE UNIQUE INDEX evidence_final ON evidence_events (tenant_id, evidence_id) WHERE status IN ('ready', 'rejected');

CREATE TABLE audit_log (
  tenant_id text NOT NULL REFERENCES tenants (id),
  seq bigint NOT NULL,
  at timestamptz NOT NULL,
  actor_id text NOT NULL,
  actor text NOT NULL,
  role text NOT NULL,
  type text NOT NULL,
  summary text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}',
  prev text NOT NULL,
  hash text NOT NULL,
  PRIMARY KEY (tenant_id, seq)
);

CREATE TABLE approvals (
  tenant_id text NOT NULL REFERENCES tenants (id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  voice_id text NOT NULL,
  field_id text NOT NULL,
  status text NOT NULL CHECK (status IN ('accepted', 'edited', 'dismissed')),
  "values" jsonb NOT NULL,
  approved_by text NOT NULL,
  approver_role text NOT NULL,
  at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, approved_by) REFERENCES users (tenant_id, id)
);
CREATE INDEX approvals_voice ON approvals (tenant_id, voice_id, field_id);

CREATE TABLE ai_proposals (
  tenant_id text NOT NULL REFERENCES tenants (id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('voice', 'briefing')),
  harness_id text NOT NULL,
  harness_version text NOT NULL,
  engine text NOT NULL,
  degraded boolean NOT NULL,
  input_sha256 text NOT NULL,
  output jsonb NOT NULL,
  requested_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);

CREATE TABLE harness_versions (
  tenant_id text NOT NULL REFERENCES tenants (id),
  harness_id text NOT NULL,
  revision integer NOT NULL,
  config jsonb NOT NULL,
  note text NOT NULL,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, harness_id, revision)
);

CREATE TABLE briefings (
  tenant_id text NOT NULL REFERENCES tenants (id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  harness_id text NOT NULL,
  harness_version text NOT NULL,
  cadence text NOT NULL,
  -- Crew id for a worker brief. Empty for a tenant-wide brief.
  audience text NOT NULL DEFAULT '',
  title text NOT NULL,
  title_es text NOT NULL,
  lines jsonb NOT NULL,
  engine text NOT NULL,
  -- Scheduled slot in tenant local time. Null when a person asked for the brief.
  period_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, harness_id, cadence, audience, period_key)
);
CREATE INDEX briefings_recent ON briefings (tenant_id, created_at DESC);

CREATE TABLE spend_caps (
  tenant_id text PRIMARY KEY REFERENCES tenants (id),
  daily_usd numeric(12, 4) NOT NULL CHECK (daily_usd >= 0),
  monthly_usd numeric(12, 4) NOT NULL CHECK (monthly_usd >= 0),
  soft_alert_pct numeric(5, 2) NOT NULL,
  hard_alert_pct numeric(5, 2) NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (soft_alert_pct > 0 AND soft_alert_pct <= hard_alert_pct AND hard_alert_pct <= 100)
);

-- Running totals per local day (YYYY-MM-DD) and month (YYYY-MM). Locked while a call reserves or settles.
CREATE TABLE usage_periods (
  tenant_id text NOT NULL REFERENCES tenants (id),
  period text NOT NULL,
  spent_usd numeric(14, 8) NOT NULL DEFAULT 0,
  reserved_usd numeric(14, 8) NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, period)
);

CREATE TABLE usage_reservations (
  tenant_id text NOT NULL REFERENCES tenants (id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  day text NOT NULL,
  month text NOT NULL,
  usd numeric(14, 8) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);

CREATE TABLE usage_ledger (
  tenant_id text NOT NULL REFERENCES tenants (id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  role text NOT NULL,
  harness_id text NOT NULL,
  provider text NOT NULL,
  model text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('llm', 'stt', 'sms', 'storage')),
  input_tokens integer NOT NULL DEFAULT 0,
  cached_tokens integer NOT NULL DEFAULT 0,
  output_tokens integer NOT NULL DEFAULT 0,
  audio_seconds numeric(12, 3) NOT NULL DEFAULT 0,
  storage_bytes bigint NOT NULL DEFAULT 0,
  messages integer NOT NULL DEFAULT 0,
  estimated_cost_usd numeric(14, 8) NOT NULL CHECK (estimated_cost_usd >= 0),
  -- ok, error (not billed), or unknown (timed out, so it is charged at the reserved estimate).
  outcome text NOT NULL CHECK (outcome IN ('ok', 'error', 'unknown')),
  month text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);
CREATE INDEX usage_month ON usage_ledger (tenant_id, month);

CREATE TABLE usage_alerts (
  tenant_id text NOT NULL REFERENCES tenants (id),
  period text NOT NULL,
  threshold text NOT NULL CHECK (threshold IN ('soft', 'hard')),
  spent_usd numeric(14, 8) NOT NULL,
  cap_usd numeric(12, 4) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, period, threshold)
);

CREATE TABLE idempotency_keys (
  tenant_id text NOT NULL REFERENCES tenants (id),
  user_id text NOT NULL,
  key text NOT NULL,
  request_hash text NOT NULL,
  status integer,
  response jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id, key)
);

-- Holds hashed keys only (no tenant or person), and only the two functions below can reach it.
CREATE TABLE login_throttle (
  key_hash text PRIMARY KEY,
  hits integer NOT NULL,
  window_ends timestamptz NOT NULL
);

-- Tenant isolation -----------------------------------------------------------------------------------------------

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY[
    'users', 'memberships', 'refresh_sessions', 'workspace_heads', 'workspace_records', 'shifts', 'shift_breadcrumbs',
    'capture_locations', 'evidence', 'evidence_events',
    'audit_log', 'approvals', 'ai_proposals', 'harness_versions', 'briefings', 'spend_caps', 'usage_periods',
    'usage_reservations', 'usage_ledger', 'usage_alerts', 'idempotency_keys'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')) '
      'WITH CHECK (tenant_id = nullif(current_setting(''app.tenant_id'', true), ''''))', t);
  END LOOP;
END $$;

ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenants FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON tenants
  USING (id = nullif(current_setting('app.tenant_id', true), ''))
  WITH CHECK (id = nullif(current_setting('app.tenant_id', true), ''));
-- The owner may list tenants, so the scheduled job can find them through list_active_tenants(). No other table has this.
CREATE POLICY owner_lists_tenants ON tenants FOR SELECT TO CURRENT_USER USING (true);

-- Append-only -----------------------------------------------------------------------------------------------------

CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
END $$;

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY[
    'evidence_events', 'audit_log', 'approvals', 'ai_proposals', 'harness_versions', 'briefings', 'usage_ledger', 'usage_alerts'
  ] LOOP
    EXECUTE format('CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION forbid_change()', t);
    EXECUTE format('CREATE TRIGGER append_only_truncate BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION forbid_change()', t);
  END LOOP;
END $$;

-- Location ----------------------------------------------------------------------------------------------------------

-- Evidence and capture locations are append-only with one exception: a position may be erased. Hash, time, and links may not move.
CREATE FUNCTION only_forget_location() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.latitude IS NULL AND NEW.longitude IS NULL AND NEW.accuracy_m IS NULL
      AND to_jsonb(NEW) - ARRAY['latitude', 'longitude', 'accuracy_m'] = to_jsonb(OLD) - ARRAY['latitude', 'longitude', 'accuracy_m'] THEN
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
END $$;
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON evidence FOR EACH ROW EXECUTE FUNCTION only_forget_location();
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON capture_locations FOR EACH ROW EXECUTE FUNCTION only_forget_location();
CREATE TRIGGER append_only_truncate BEFORE TRUNCATE ON evidence FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();
CREATE TRIGGER append_only_truncate BEFORE TRUNCATE ON capture_locations FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();

-- A position is accepted only for an open, consented shift, at a time inside it. Two minutes of clock skew are allowed.
-- FOR SHARE makes a clock-out that is committing at the same moment win or wait. There is no gap between check and insert.
CREATE FUNCTION location_needs_open_shift() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s shifts%ROWTYPE;
BEGIN
  IF NEW.latitude IS NULL THEN RETURN NEW; END IF;
  SELECT * INTO s FROM shifts WHERE tenant_id = NEW.tenant_id AND id = NEW.shift_id FOR SHARE;
  IF NOT FOUND OR s.clock_out IS NOT NULL
    OR NEW.captured_at < s.clock_in - interval '2 minutes' OR NEW.captured_at > clock_timestamp() + interval '2 minutes' THEN
    RAISE EXCEPTION 'location outside an open shift' USING ERRCODE = 'check_violation', CONSTRAINT = 'location_needs_open_shift';
  END IF;
  IF s.consent_at IS NULL OR s.mode = 'fleet-only' OR (TG_TABLE_NAME = 'shift_breadcrumbs' AND s.mode <> 'active-breadcrumbs') THEN
    RAISE EXCEPTION 'location not allowed for this shift' USING ERRCODE = 'check_violation', CONSTRAINT = 'location_policy';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER needs_open_shift BEFORE INSERT ON shift_breadcrumbs FOR EACH ROW EXECUTE FUNCTION location_needs_open_shift();
CREATE TRIGGER needs_open_shift BEFORE INSERT ON capture_locations FOR EACH ROW EXECUTE FUNCTION location_needs_open_shift();
CREATE TRIGGER needs_open_shift BEFORE INSERT ON evidence FOR EACH ROW EXECUTE FUNCTION location_needs_open_shift();

-- A closed shift is history. It cannot be reopened, moved, or given a new position. Its positions can be erased.
CREATE FUNCTION shift_is_history() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE place text[] := ARRAY['in_latitude', 'in_longitude', 'in_accuracy_m', 'out_latitude', 'out_longitude', 'out_accuracy_m'];
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'shifts cannot be deleted' USING ERRCODE = 'insufficient_privilege'; END IF;
  IF OLD.clock_out IS NULL THEN RETURN NEW; END IF;
  IF NEW.in_latitude IS NULL AND NEW.in_longitude IS NULL AND NEW.in_accuracy_m IS NULL
    AND NEW.out_latitude IS NULL AND NEW.out_longitude IS NULL AND NEW.out_accuracy_m IS NULL
    AND to_jsonb(NEW) - place = to_jsonb(OLD) - place THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'a closed shift cannot change' USING ERRCODE = 'insufficient_privilege';
END $$;
CREATE TRIGGER history BEFORE UPDATE OR DELETE ON shifts FOR EACH ROW EXECUTE FUNCTION shift_is_history();

-- Retention. heavyops_app cannot update evidence, so it gets this one function instead of a wider grant. It works on the
-- current tenant only, can only erase positions, and never touches a hash, a time, or a file. Breadcrumbs are nothing
-- but a position, so those rows are deleted.
CREATE FUNCTION forget_old_locations(p_days integer) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE before timestamptz := now() - make_interval(days => p_days); total integer := 0; n integer;
BEGIN
  IF p_days IS NULL OR p_days < 1 THEN RAISE EXCEPTION 'retention must be at least one day'; END IF;
  IF nullif(current_setting('app.tenant_id', true), '') IS NULL THEN RAISE EXCEPTION 'a tenant is required'; END IF;
  DELETE FROM shift_breadcrumbs WHERE tenant_id = current_setting('app.tenant_id') AND captured_at < before;
  GET DIAGNOSTICS n = ROW_COUNT; total := total + n;
  UPDATE evidence SET latitude = NULL, longitude = NULL, accuracy_m = NULL
    WHERE tenant_id = current_setting('app.tenant_id') AND latitude IS NOT NULL AND captured_at < before;
  GET DIAGNOSTICS n = ROW_COUNT; total := total + n;
  UPDATE capture_locations SET latitude = NULL, longitude = NULL, accuracy_m = NULL
    WHERE tenant_id = current_setting('app.tenant_id') AND latitude IS NOT NULL AND captured_at < before;
  GET DIAGNOSTICS n = ROW_COUNT; total := total + n;
  UPDATE shifts SET in_latitude = NULL, in_longitude = NULL, in_accuracy_m = NULL, out_latitude = NULL, out_longitude = NULL, out_accuracy_m = NULL
    WHERE tenant_id = current_setting('app.tenant_id') AND clock_out < before AND (in_latitude IS NOT NULL OR out_latitude IS NOT NULL);
  GET DIAGNOSTICS n = ROW_COUNT; total := total + n;
  RETURN total;
END $$;

-- The database computes the chain, so the API cannot choose a sequence, a time, or a hash.
CREATE FUNCTION audit_hash(seq bigint, at timestamptz, actor_id text, actor text, role text, type text, summary text, detail jsonb, prev text)
RETURNS text LANGUAGE sql STABLE AS $$
  SELECT encode(sha256(convert_to(jsonb_build_array(
    seq, to_char(at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'), actor_id, actor, role, type, summary, detail, prev)::text, 'UTF8')), 'hex')
$$;

CREATE FUNCTION audit_chain() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE last_seq bigint; last_hash text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('audit:' || NEW.tenant_id, 0));
  SELECT a.seq, a.hash INTO last_seq, last_hash FROM audit_log a WHERE a.tenant_id = NEW.tenant_id ORDER BY a.seq DESC LIMIT 1;
  NEW.seq := coalesce(last_seq, 0) + 1;
  NEW.at := clock_timestamp();
  NEW.prev := coalesce(last_hash, 'genesis');
  NEW.hash := audit_hash(NEW.seq, NEW.at, NEW.actor_id, NEW.actor, NEW.role, NEW.type, NEW.summary, NEW.detail, NEW.prev);
  RETURN NEW;
END $$;
CREATE TRIGGER audit_chain BEFORE INSERT ON audit_log FOR EACH ROW EXECUTE FUNCTION audit_chain();

-- First broken sequence for the current tenant, or null when the chain is intact.
CREATE FUNCTION audit_first_break() RETURNS bigint LANGUAGE sql STABLE AS $$
  SELECT min(seq) FROM (
    SELECT seq, hash, prev,
      audit_hash(seq, at, actor_id, actor, role, type, summary, detail, prev) AS want,
      coalesce(lag(hash) OVER (ORDER BY seq), 'genesis') AS want_prev,
      row_number() OVER (ORDER BY seq) AS want_seq
    FROM audit_log
  ) t WHERE hash <> want OR prev <> want_prev OR seq <> want_seq
$$;

-- Login -----------------------------------------------------------------------------------------------------------

-- Login happens before there is a verified tenant, and heavyops_app cannot read password_hash at all (see the column
-- grants below). This function is the one way to a hash. It returns at most one active user, for one exact tenant and
-- email, and cannot list anything. It sets the tenant only while it runs, because FORCE RLS applies to its owner too.
CREATE FUNCTION auth_find_login(p_tenant text, p_email text)
RETURNS TABLE (user_id text, password_hash text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE before text := coalesce(current_setting('app.tenant_id', true), '');
BEGIN
  PERFORM set_config('app.tenant_id', p_tenant, true);
  RETURN QUERY
    SELECT u.id, u.password_hash FROM users u
    JOIN memberships m ON m.tenant_id = u.tenant_id AND m.user_id = u.id
    JOIN tenants t ON t.id = u.tenant_id
    WHERE u.tenant_id = p_tenant AND u.email <> '' AND lower(u.email) = lower(p_email) AND u.password_hash IS NOT NULL AND m.active AND t.active
    LIMIT 1;
  PERFORM set_config('app.tenant_id', before, true);
END $$;

-- Counts one attempt against each key and answers whether every key is still inside its limit.
-- Counting first means parallel guesses cannot all slip through before the first failure is written.
CREATE FUNCTION auth_throttle(p_keys text[], p_limits integer[], p_window_seconds integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE allowed boolean := true; n integer; i integer;
BEGIN
  FOR i IN 1 .. array_length(p_keys, 1) LOOP
    INSERT INTO login_throttle AS t (key_hash, hits, window_ends)
    VALUES (p_keys[i], 1, now() + make_interval(secs => p_window_seconds))
    ON CONFLICT (key_hash) DO UPDATE SET
      hits = CASE WHEN t.window_ends < now() THEN 1 ELSE t.hits + 1 END,
      window_ends = CASE WHEN t.window_ends < now() THEN excluded.window_ends ELSE t.window_ends END
    RETURNING hits INTO n;
    IF n > p_limits[i] THEN allowed := false; END IF;
  END LOOP;
  DELETE FROM login_throttle WHERE window_ends < now() - interval '1 day';
  RETURN allowed;
END $$;

CREATE FUNCTION auth_throttle_clear(p_key text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  DELETE FROM login_throttle WHERE key_hash = p_key
$$;

-- The scheduler has to know which tenants exist. Id and time zone only.
CREATE FUNCTION list_active_tenants() RETURNS TABLE (id text, timezone text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT t.id, t.timezone FROM tenants t WHERE t.active ORDER BY t.id
$$;

REVOKE ALL ON FUNCTION auth_find_login(text, text), auth_throttle(text[], integer[], integer), auth_throttle_clear(text), list_active_tenants(), forget_old_locations(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_find_login(text, text), auth_throttle(text[], integer[], integer), auth_throttle_clear(text), list_active_tenants(), forget_old_locations(integer) TO heavyops_app;

-- Grants ----------------------------------------------------------------------------------------------------------

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;

GRANT SELECT ON tenants TO heavyops_app;
GRANT SELECT (tenant_id, id, email, name, title, employee_id, created_at) ON users TO heavyops_app;
GRANT INSERT (tenant_id, id, email, name, title, employee_id) ON users TO heavyops_app;
GRANT UPDATE (email, name, title, employee_id) ON users TO heavyops_app;
GRANT SELECT, INSERT ON memberships TO heavyops_app;
GRANT UPDATE (role, active, updated_at) ON memberships TO heavyops_app;
GRANT SELECT, INSERT, DELETE ON refresh_sessions TO heavyops_app;
GRANT UPDATE (used_at, revoked_at) ON refresh_sessions TO heavyops_app;
GRANT SELECT, INSERT ON workspace_heads, workspace_records TO heavyops_app;
GRANT UPDATE (version) ON workspace_heads TO heavyops_app;
GRANT UPDATE (value, version, updated_by, updated_at, deleted) ON workspace_records TO heavyops_app;
GRANT SELECT, INSERT ON shifts, shift_breadcrumbs, capture_locations TO heavyops_app;
GRANT UPDATE (clock_out, out_latitude, out_longitude, out_accuracy_m, out_captured_at, out_source) ON shifts TO heavyops_app;
GRANT SELECT, INSERT ON evidence, evidence_events, audit_log, approvals, harness_versions, usage_ledger, usage_alerts TO heavyops_app;
GRANT SELECT ON ai_proposals, briefings TO heavyops_app;
GRANT SELECT, INSERT, UPDATE ON spend_caps, usage_periods TO heavyops_app;
GRANT SELECT, INSERT, DELETE ON usage_reservations TO heavyops_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON idempotency_keys TO heavyops_app;

GRANT SELECT, INSERT ON ai_proposals, briefings TO heavyops_ai;
