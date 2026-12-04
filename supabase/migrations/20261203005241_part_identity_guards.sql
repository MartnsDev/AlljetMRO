-- Generated migration restored from the isolated local database.
-- Existing rows are preserved; no catalogs or serials are merged.
-- Guard functions stay VOLATILE: each query after an advisory lock sees fresh commits.
CREATE OR REPLACE FUNCTION public.find_part_identity(p_part_number text DEFAULT NULL::text, p_serial_number text DEFAULT NULL::text, p_catalog uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 with catalogs as (
  select id,name,part_number,manufacturer,archived_at from public.part_catalog
  where (p_catalog is not null or coalesce(btrim(p_part_number),'')<>'')
  and (p_catalog is null or id=p_catalog)
  and (coalesce(btrim(p_part_number),'')='' or lower(btrim(part_number))=lower(btrim(p_part_number)))
 ), matches as (
  select i.id,i.catalog_id,i.serial_number,p.part_number,p.manufacturer,i.archived_at
  from public.part_instances i join catalogs p on p.id=i.catalog_id
  where coalesce(btrim(p_serial_number),'')<>'' and lower(btrim(i.serial_number))=lower(btrim(p_serial_number))
 )
 select jsonb_build_object('catalogs',coalesce((select jsonb_agg(c) from (select * from catalogs order by id limit 6)c),'[]'::jsonb),
 'units',coalesce((select jsonb_agg(i) from (select * from matches order by id limit 6)i),'[]'::jsonb));
$function$
;
CREATE OR REPLACE FUNCTION public.guard_document_reference()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare active_target boolean;
begin
 if TG_TABLE_NAME='document_links' and TG_OP='UPDATE' then
  if new.document_id is distinct from old.document_id or new.entity is distinct from old.entity or new.entity_id is distinct from old.entity_id then raise exception 'PART_IDENTITY_IMMUTABLE';end if;
  if new.archived_at is not null or old.archived_at is null then return new;end if;
 end if;
 perform 1 from public.documents where id=new.document_id and archived_at is null for share;
 if not found then raise exception 'PART_REFERENCE_INVALID';end if;
 if TG_TABLE_NAME='document_links' and new.archived_at is null then
  if new.entity not in ('part_instances','tools','stock_lots','aircraft','maintenance_tasks','work_orders','external_shipments','organizations','tool_calibrations','stock_movements') then raise exception 'INVALID_OPERATION';end if;
  execute format('select archived_at is null from public.%I where id=$1 for share',new.entity) into active_target using new.entity_id;
  if active_target is distinct from true then raise exception 'PART_REFERENCE_INVALID';end if;
  perform pg_advisory_xact_lock(hashtextextended('document-link:'||jsonb_build_array(new.document_id,new.entity,new.entity_id)::text,0));
  if exists(select 1 from public.document_links l where l.document_id=new.document_id and l.entity=new.entity and l.entity_id=new.entity_id and l.id<>new.id and l.archived_at is null) then raise exception 'DOCUMENT_LINK_EXISTS';end if;
 end if;
 return new;
end $function$
;
CREATE OR REPLACE FUNCTION public.guard_part_identity()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare catalog public.part_catalog; pn text; maker text; sn text;
begin
 if TG_TABLE_NAME='part_catalog' then
  new.part_number:=btrim(new.part_number);new.manufacturer:=nullif(btrim(new.manufacturer),'');
  if length(new.part_number) not between 1 and 200 or new.part_number ~ U&'[\0001-\001f\007f-\009f\00ad\061c\200b-\200f\202a-\202e\2060-\206f\feff]' or coalesce(new.manufacturer,'') ~ U&'[\0001-\001f\007f-\009f\00ad\061c\200b-\200f\202a-\202e\2060-\206f\feff]' then raise exception 'INVALID_OPERATION';end if;
  pn:=lower(new.part_number);maker:=lower(coalesce(new.manufacturer,''));
  if TG_OP='UPDATE' then
   if pn<>lower(btrim(old.part_number)) or maker<>lower(coalesce(nullif(btrim(old.manufacturer),''),'')) then raise exception 'PART_IDENTITY_IMMUTABLE';end if;
   return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('catalog:'||jsonb_build_array(pn,maker)::text,0));
  if exists(select 1 from public.part_catalog p where lower(btrim(p.part_number))=pn and lower(coalesce(nullif(btrim(p.manufacturer),''),''))=maker) then raise exception 'PART_IDENTIFIER_CONFLICT';end if;
 else
  new.serial_number:=btrim(new.serial_number);sn:=lower(new.serial_number);
  if length(new.serial_number) not between 1 and 200 or new.serial_number ~ U&'[\0001-\001f\007f-\009f\00ad\061c\200b-\200f\202a-\202e\2060-\206f\feff]' then raise exception 'INVALID_OPERATION';end if;
  if TG_OP='UPDATE' and (new.catalog_id is distinct from old.catalog_id or sn<>lower(btrim(old.serial_number))) then raise exception 'PART_IDENTITY_IMMUTABLE';end if;
  select * into catalog from public.part_catalog where id=new.catalog_id and archived_at is null for share;
  if not found then raise exception 'PART_REFERENCE_INVALID';end if;
  if TG_OP='UPDATE' then return new;end if;
  perform 1 from public.locations where id=new.location_id and active and archived_at is null for share;
  if not found then raise exception 'PART_REFERENCE_INVALID';end if;
  pn:=lower(btrim(catalog.part_number));maker:=lower(coalesce(nullif(btrim(catalog.manufacturer),''),''));
  perform pg_advisory_xact_lock(hashtextextended('serial:'||jsonb_build_array(pn,maker,sn)::text,0));
  -- Include equivalent legacy catalogs; preserve their rows, but prevent new duplicates.
  if exists(select 1 from public.part_instances i join public.part_catalog p on p.id=i.catalog_id where lower(btrim(p.part_number))=pn and lower(coalesce(nullif(btrim(p.manufacturer),''),''))=maker and lower(btrim(i.serial_number))=sn) then raise exception 'PART_IDENTIFIER_CONFLICT';end if;
 end if;
 return new;
end $function$
;
CREATE TRIGGER guard_catalog_identity BEFORE INSERT OR UPDATE OF part_number, manufacturer ON public.part_catalog FOR EACH ROW EXECUTE FUNCTION guard_part_identity();
CREATE TRIGGER guard_serial_identity BEFORE INSERT OR UPDATE OF catalog_id, serial_number ON public.part_instances FOR EACH ROW EXECUTE FUNCTION guard_part_identity();
CREATE TRIGGER guard_document_link BEFORE INSERT OR UPDATE ON public.document_links FOR EACH ROW EXECUTE FUNCTION guard_document_reference();
CREATE TRIGGER guard_document_version_reference BEFORE INSERT ON public.document_versions FOR EACH ROW EXECUTE FUNCTION guard_document_reference();
create index if not exists catalog_identity_lookup on public.part_catalog(lower(btrim(part_number)),lower(coalesce(nullif(btrim(manufacturer),''),'')));
create index if not exists part_identity_lookup on public.part_instances(catalog_id,lower(btrim(serial_number)));
revoke all on function public.guard_part_identity(), public.guard_document_reference(), public.find_part_identity(text,text,uuid) from public,anon,authenticated;
grant execute on function public.find_part_identity(text,text,uuid) to service_role;
notify pgrst,'reload schema';
