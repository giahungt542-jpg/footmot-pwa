-- FOOTMOT: proposed timestamp-ordering correction for public.footmot_save
-- REVIEW ONLY. This file is NOT an applied migration.
-- Do not run it in production until the owner has reviewed the change and
-- a tested rollback/backup plan is in place.
--
-- Verified live signature:
--   (jsonb, timestamptz, text, text) RETURNS timestamptz
--
-- The only behavioral change from the inspected live function is that
-- clock_timestamp() is assigned AFTER the row lock and revision check for
-- existing rows. This prevents a transaction that waited on FOR UPDATE from
-- writing a timestamp captured before the transaction it waited for.
-- For the first-row insert path, the timestamp is assigned immediately before
-- INSERT. The existing RLS/invoker model and backup behavior are preserved.

CREATE OR REPLACE FUNCTION public.footmot_save(
  p_payload jsonb,
  p_expected timestamp with time zone,
  p_device text,
  p_reason text
)
RETURNS timestamp with time zone
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
declare
  cur public.footmot_data%rowtype;
  stamp timestamptz;
begin
  if auth.uid() is null then
    raise exception 'chua dang nhap';
  end if;

  -- Validate JSON types before calling array-only functions. Keep these
  -- checks separate so malformed scalar/object input cannot reach
  -- jsonb_array_length() through an optimizer-reordered OR expression.
  if jsonb_typeof(p_payload->'players') is distinct from 'array' then
    raise exception 'du lieu khong hop le';
  end if;

  if jsonb_array_length(p_payload->'players') = 0 then
    raise exception 'du lieu khong hop le';
  end if;

  if jsonb_typeof(p_payload->'clubs') is distinct from 'array' then
    raise exception 'du lieu khong hop le';
  end if;

  select *
    into cur
    from public.footmot_data
   where owner_id = auth.uid()
   for update;

  if not found then
    if p_expected is not null then
      return null;
    end if;

    stamp := clock_timestamp();

    insert into public.footmot_data(owner_id, payload, updated_at)
    values (auth.uid(), p_payload, stamp)
    on conflict do nothing;

    if not found then
      return null;
    end if;

    return stamp;
  end if;

  if p_expected is null or cur.updated_at is distinct from p_expected then
    return null;
  end if;

  -- Generate the revision only after acquiring the row lock and validating
  -- the expected revision, so it cannot predate a write we just waited for.
  stamp := greatest(clock_timestamp(), cur.updated_at + interval '1 microsecond');

  insert into public.footmot_backups(device, reason, players, payload)
  values (
    p_device,
    p_reason,
    jsonb_array_length(cur.payload->'players'),
    cur.payload
  );

  update public.footmot_data
     set payload = p_payload,
         updated_at = stamp
   where owner_id = auth.uid();

  return stamp;
end
$function$;
