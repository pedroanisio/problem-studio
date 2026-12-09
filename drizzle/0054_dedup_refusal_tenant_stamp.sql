-- An exact_hash audit row records a REFUSED create: its source_id is the
-- candidate id the API generated and then refused to insert. 0022's stamp looked
-- the tenant up from the source row only, found none, and RAISEd. That turned
-- the 409 duplicate_resource into a 500.
--
-- For exact_hash only, the tenant falls back to the TARGET row: the existing
-- duplicate the refusal names, in the same table. The caller-supplied tenant is
-- still never trusted for claims/facts. With neither row found, the stamp still
-- RAISEs, so a refusal cannot be recorded against a tenant nothing vouches for.
-- Under RLS the lookup sees only the writer's own tenant, so the fallback cannot
-- stamp a row into another tenant.
CREATE OR REPLACE FUNCTION stamp_deduplication_result_tenant_id() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  parent_tenant_id text;
BEGIN
  IF NEW.source_table = 'claims' THEN
    SELECT tenant_id INTO parent_tenant_id FROM claims WHERE id = NEW.source_id;
    IF parent_tenant_id IS NULL AND NEW.match_type = 'exact_hash' THEN
      SELECT tenant_id INTO parent_tenant_id FROM claims WHERE id = NEW.target_id;
    END IF;
  ELSIF NEW.source_table = 'facts' THEN
    SELECT tenant_id INTO parent_tenant_id FROM facts WHERE id = NEW.source_id;
    IF parent_tenant_id IS NULL AND NEW.match_type = 'exact_hash' THEN
      SELECT tenant_id INTO parent_tenant_id FROM facts WHERE id = NEW.target_id;
    END IF;
  ELSE
    parent_tenant_id := NEW.tenant_id;
  END IF;

  IF parent_tenant_id IS NULL THEN
    RAISE EXCEPTION 'tenant stamp source not found for deduplication_results %.%', NEW.source_table, NEW.source_id;
  END IF;

  NEW.tenant_id := parent_tenant_id;
  RETURN NEW;
END;
$$;
