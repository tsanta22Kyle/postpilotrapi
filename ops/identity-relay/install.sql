-- Apply as a privileged Supabase database operator after review. This installs
-- an outbox; it does not grant the relay credentials or send any network traffic.
CREATE SCHEMA IF NOT EXISTS postpilot_identity;
REVOKE ALL ON SCHEMA postpilot_identity FROM PUBLIC;

CREATE SEQUENCE IF NOT EXISTS postpilot_identity.event_version;
CREATE TABLE IF NOT EXISTS postpilot_identity.outbox (
  event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version bigint NOT NULL DEFAULT nextval('postpilot_identity.event_version'),
  event_type text NOT NULL CHECK (event_type IN ('identity.upsert', 'identity.delete')),
  subject uuid NOT NULL,
  email text,
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION postpilot_identity.capture_user() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, postpilot_identity AS $$
DECLARE identity_id uuid;
BEGIN
  identity_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END;
  PERFORM pg_advisory_xact_lock(hashtextextended(identity_id::text, 721));
  INSERT INTO postpilot_identity.outbox(event_type, subject, email)
  VALUES (CASE WHEN TG_OP = 'DELETE' THEN 'identity.delete' ELSE 'identity.upsert' END,
          identity_id, CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE NEW.email END);
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
REVOKE ALL ON FUNCTION postpilot_identity.capture_user() FROM PUBLIC;
CREATE OR REPLACE TRIGGER postpilot_identity_capture
AFTER INSERT OR UPDATE OR DELETE ON auth.users
FOR EACH ROW EXECUTE FUNCTION postpilot_identity.capture_user();

-- Run once after installing the trigger to enqueue existing users. Row locks
-- serialize each snapshot with subsequent writes to that auth.users row.
CREATE OR REPLACE FUNCTION postpilot_identity.enqueue_existing() RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, postpilot_identity AS $$
DECLARE identity_row record; enqueued bigint := 0;
BEGIN
  FOR identity_row IN SELECT id, email FROM auth.users ORDER BY id FOR UPDATE LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended(identity_row.id::text, 721));
    INSERT INTO postpilot_identity.outbox(event_type, subject, email)
    VALUES ('identity.upsert', identity_row.id, identity_row.email);
    enqueued := enqueued + 1;
  END LOOP;
  RETURN enqueued;
END;
$$;
REVOKE ALL ON FUNCTION postpilot_identity.enqueue_existing() FROM PUBLIC;
