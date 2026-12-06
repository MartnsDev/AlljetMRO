begin;
-- Individual identity remains part_instances, never a second stock balance.
create table public.component_profiles(
 id uuid primary key references public.part_instances(id), created_at timestamptz not null default now(), updated_at timestamptz not null default now(), version int not null default 1,
 name text, description text, internal_code text, model text, category text, ata text, system text, subsystem text, notes text,
 hours numeric check(hours>=0 and hours<=1000000000), cycles bigint check(cycles>=0 and cycles<=1000000000), expires_at date, life_limit text, evidence_document_id uuid references public.documents,
 check((hours is null and cycles is null and expires_at is null and life_limit is null) or evidence_document_id is not null)
);
create table public.component_installations(
 id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now(), version int not null default 1,
 part_id uuid not null references public.part_instances, aircraft_id uuid not null references public.aircraft, position text, position_key text generated always as (lower(btrim(position))) stored,
 installed_at date, removed_at date, closed_at timestamptz, legacy boolean not null default false,
 installed_by uuid references public.mechanics, removed_by uuid references public.mechanics, work_order_id uuid references public.work_orders, removal_work_order_id uuid references public.work_orders,
 removal_reason text, removal_condition text, destination_id uuid references public.locations,
 installation_snapshot jsonb not null, removal_snapshot jsonb, main_photo_id uuid,
 check(removed_at is null or installed_at is null or removed_at>=installed_at)
);
create unique index component_active_unit on public.component_installations(part_id) where closed_at is null;
-- Preserve ambiguous legacy positions; new registrations are checked against ALL active units.
create unique index component_active_position on public.component_installations(aircraft_id,lower(btrim(position))) where closed_at is null and not legacy and position is not null;
create index component_position_history on public.component_installations(aircraft_id,lower(btrim(position)),created_at desc);
create index component_part_history on public.component_installations(part_id,created_at desc);
create table public.component_photos(
 id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now(), version int not null default 1,
 part_id uuid not null references public.part_instances, installation_id uuid references public.component_installations,
 document_version_id uuid not null unique references public.document_versions, mechanic_id uuid not null references public.mechanics,
 caption text not null check(length(caption) between 1 and 1000), kind text not null check(kind in ('general','identification','plate','serial','location','detail'))
);
alter table public.component_installations add constraint component_main_photo_fk foreign key(main_photo_id) references public.component_photos;
create index component_photo_part on public.component_photos(part_id,created_at desc);
create index component_photo_installation on public.component_photos(installation_id,created_at desc);
create index component_profile_evidence on public.component_profiles(evidence_document_id);
create index component_installation_actor on public.component_installations(installed_by);
create index component_removal_actor on public.component_installations(removed_by);
create index component_installation_wo on public.component_installations(work_order_id);
create index component_removal_wo on public.component_installations(removal_work_order_id);
create index component_destination on public.component_installations(destination_id);
create index component_photo_actor on public.component_photos(mechanic_id);
-- No invented physical dates, actors or technical acceptance for existing installations.
insert into public.component_installations(part_id,aircraft_id,position,legacy,installation_snapshot)
select i.id,i.aircraft_id,i.position,true,jsonb_build_object('unit',to_jsonb(i),'catalog',to_jsonb(p),'aircraft',to_jsonb(a),'source','legacy; physical installation date and actor unknown')
from public.part_instances i join public.part_catalog p on p.id=i.catalog_id join public.aircraft a on a.id=i.aircraft_id where i.logistics='installed';
do $$declare t text;begin
 foreach t in array array['component_profiles','component_installations','component_photos'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from anon,authenticated',t);
 execute format('revoke all on public.%I from public,service_role',t);
 execute format('grant select,insert,update on public.%I to service_role',t);
 execute format('create trigger no_truncate_%I before truncate on public.%I for each statement execute function public.no_audit_rewrite()',t,t);
 execute format('create trigger touch_%I before update on public.%I for each row execute function public.touch_record()',t,t);
 execute format('create trigger audit_%I after insert or update or delete on public.%I for each row execute function public.audit_change()',t,t);
 execute format('create trigger no_delete_%I before delete on public.%I for each row execute function public.no_audit_rewrite()',t,t);
 end loop;
end$$;
-- One serialized transition stream, including the pre-existing movement and dispatch operations.
create function public.component_transition() returns trigger language plpgsql set search_path='' as $$
declare e public.component_installations; c jsonb; snap jsonb; actor uuid:=nullif(current_setting('app.mechanic_id',true),'')::uuid;begin
 c:=coalesce(nullif(current_setting('app.component_context',true),''),'{}')::jsonb;
 if TG_OP='UPDATE' and old.logistics='installed' and new.logistics='installed' then
  if new.aircraft_id is distinct from old.aircraft_id or new.position is distinct from old.position then raise exception 'COMPONENT_REMOVE_FIRST';end if;
  return new;
 end if;
 if new.logistics='installed' then
  if TG_OP='UPDATE' and old.logistics<>'stored' then raise exception 'UNAVAILABLE';end if;
  perform 1 from public.part_catalog where id=new.catalog_id and archived_at is null for share;
  if not found then raise exception 'UNAVAILABLE';end if;
  if (c->>'installed_at')::date is not null and exists(select 1 from public.component_installations where part_id=new.id and removed_at>(c->>'installed_at')::date) then raise exception 'INVALID_OPERATION';end if;
  if nullif(btrim(new.position),'') is null or length(new.position)>200 or new.position ~ U&'[\0001-\001f\007f-\009f\00ad\061c\200b-\200f\202a-\202e\2060-\206f\feff]' then raise exception 'COMPONENT_POSITION_REQUIRED';end if;
  perform pg_advisory_xact_lock(hashtextextended('component-position:'||new.aircraft_id::text||':'||lower(btrim(new.position)),0));
  perform 1 from public.aircraft where id=new.aircraft_id and status='active' and archived_at is null for share;
  if not found then raise exception 'UNAVAILABLE';end if;
  if exists(select 1 from public.component_installations where aircraft_id=new.aircraft_id and lower(btrim(position))=lower(btrim(new.position)) and closed_at is null and part_id<>new.id) then raise exception 'COMPONENT_POSITION_OCCUPIED';end if;
  if new.condition<>'serviceable' or new.documentation<>'complete' or new.archived_at is not null then raise exception 'UNAVAILABLE';end if;
  if exists(select 1 from public.component_profiles where id=new.id and expires_at<(now() at time zone 'America/Sao_Paulo')::date) then raise exception 'UNAVAILABLE';end if;
  select jsonb_build_object('unit',to_jsonb(new),'catalog',to_jsonb(p),'aircraft',to_jsonb(a),'profile',(select to_jsonb(cp) from public.component_profiles cp where cp.id=new.id)) into snap from public.part_catalog p,public.aircraft a where p.id=new.catalog_id and a.id=new.aircraft_id;
  insert into public.component_installations(part_id,aircraft_id,position,installed_at,installed_by,work_order_id,installation_snapshot)
  values(new.id,new.aircraft_id,btrim(new.position),(c->>'installed_at')::date,actor,(c->>'work_order_id')::uuid,snap);
 elsif TG_OP='UPDATE' and old.logistics='installed' then
  select * into e from public.component_installations where part_id=old.id and closed_at is null for update;
  if not found then raise exception 'CONFLICT';end if;
  update public.component_installations set closed_at=now(),removed_at=(c->>'removed_at')::date,removed_by=actor,removal_work_order_id=(c->>'work_order_id')::uuid,
  removal_reason=current_setting('app.reason',true),removal_condition=new.condition,destination_id=new.location_id,removal_snapshot=to_jsonb(new) where id=e.id;
 end if;
 return new;
end$$;
create trigger component_transition after insert or update of logistics,aircraft_id,position on public.part_instances for each row execute function public.component_transition();
-- Evidence associations and snapshots cannot be rewritten by a correction.
create function public.component_evidence_guard() returns trigger language plpgsql set search_path='' as $$begin
 if TG_TABLE_NAME='component_photos' then
  if (to_jsonb(new)-array['caption','version','updated_at']) is distinct from (to_jsonb(old)-array['caption','version','updated_at']) then raise exception 'FORBIDDEN';end if;
 else
  if (to_jsonb(new)-array['position_key','closed_at','removed_at','removed_by','removal_work_order_id','removal_reason','removal_condition','destination_id','removal_snapshot','main_photo_id','version','updated_at']) is distinct from (to_jsonb(old)-array['position_key','closed_at','removed_at','removed_by','removal_work_order_id','removal_reason','removal_condition','destination_id','removal_snapshot','main_photo_id','version','updated_at']) then raise exception 'FORBIDDEN';end if;
  if old.closed_at is not null then raise exception 'FORBIDDEN';end if;
 end if;
 return new;
end$$;
create trigger component_photo_immutable before update on public.component_photos for each row execute function public.component_evidence_guard();
create trigger component_installation_immutable before update on public.component_installations for each row execute function public.component_evidence_guard();
revoke all on function public.component_evidence_guard() from public,anon,authenticated,service_role;
-- All writes enter through the existing session/confirmation/idempotency boundary.
create function public.component_operation(action text,d jsonb) returns jsonb language plpgsql set search_path='' as $$
declare unit public.part_instances; replacement public.part_instances; ep public.component_installations; pf public.component_profiles; photo public.component_photos; doc uuid; ver uuid; result jsonb; actor uuid:=nullif(current_setting('app.mechanic_id',true),'')::uuid; p jsonb; k text; wo uuid; date_now date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
 if actor is null or nullif(current_setting('app.operation_id',true),'') is null then raise exception 'FORBIDDEN';end if;
 if action not in ('component_profile','component_install','component_remove','component_replace','component_photo','component_photo_edit','component_main_photo') then raise exception 'INVALID_OPERATION';end if;
 -- Serialize multi-unit transitions; unit locks then follow UUID order, shared with simple moves.
 if action='component_replace' then
  if d->>'part_id'=d->>'replacement_id' then raise exception 'INVALID_OPERATION';end if;
  perform 1 from public.part_instances where id in ((d->>'part_id')::uuid,(d->>'replacement_id')::uuid) order by id for update;
 end if;
 select * into unit from public.part_instances where id=(d->>'part_id')::uuid and archived_at is null for update;
 if not found then raise exception 'NOT_FOUND';end if;
 if unit.version is distinct from (d->>'version')::int then raise exception 'CONFLICT';end if;
 select * into ep from public.component_installations where part_id=unit.id and closed_at is null for update;
 if action in ('component_install','component_remove','component_replace') then
  if (d->>'installed_at')::date>date_now or (d->>'removed_at')::date>date_now then raise exception 'INVALID_OPERATION';end if;
  if action in ('component_remove','component_replace') and (ep.id is null or d->>'removed_at' is null or d->>'installation_id' is distinct from ep.id::text) then raise exception 'CONFLICT';end if;
  if action in ('component_install','component_replace') and d->>'installed_at' is null then raise exception 'INVALID_OPERATION';end if;
  if action='component_replace' and (d->>'installed_at')::date<(d->>'removed_at')::date then raise exception 'INVALID_OPERATION';end if;
  wo:=(d->>'work_order_id')::uuid;
  if wo is not null then
   perform 1 from public.work_orders where id=wo and aircraft_id=coalesce(ep.aircraft_id,(d->>'aircraft_id')::uuid) and archived_at is null and status not in ('administratively_complete','cancelled') for share;
   if not found then raise exception 'COMPONENT_WORK_ORDER';end if;
  end if;
  perform set_config('app.component_context',d::text,true);
 end if;
 if action='component_profile' then
  p:=d->'profile';
  if jsonb_typeof(p) is distinct from 'object' or exists(select 1 from jsonb_object_keys(p) x where x not in ('name','description','internal_code','model','category','ata','system','subsystem','notes','hours','cycles','expires_at','life_limit','evidence_document_id')) then raise exception 'INVALID_OPERATION';end if;
  for k in select jsonb_object_keys(p) loop if length(coalesce(p->>k,''))>5000 then raise exception 'INVALID_OPERATION';end if;end loop;
  if p->>'evidence_document_id' is not null then
   perform 1 from public.documents where id=(p->>'evidence_document_id')::uuid and archived_at is null for share;
   if not found or not exists(select 1 from public.document_links where document_id=(p->>'evidence_document_id')::uuid and entity='part_instances' and entity_id=unit.id and archived_at is null) then raise exception 'COMPONENT_EVIDENCE';end if;
  end if;
  select * into pf from jsonb_populate_record(null::public.component_profiles,p);
  insert into public.component_profiles(id,name,description,internal_code,model,category,ata,system,subsystem,notes,hours,cycles,expires_at,life_limit,evidence_document_id)
  values(unit.id,pf.name,pf.description,pf.internal_code,pf.model,pf.category,pf.ata,pf.system,pf.subsystem,pf.notes,pf.hours,pf.cycles,pf.expires_at,pf.life_limit,pf.evidence_document_id)
  on conflict(id) do update set name=excluded.name,description=excluded.description,internal_code=excluded.internal_code,model=excluded.model,category=excluded.category,ata=excluded.ata,system=excluded.system,subsystem=excluded.subsystem,notes=excluded.notes,hours=excluded.hours,cycles=excluded.cycles,expires_at=excluded.expires_at,life_limit=excluded.life_limit,evidence_document_id=excluded.evidence_document_id;
 elsif action='component_install' then
  if unit.logistics<>'stored' then raise exception 'UNAVAILABLE';end if;
  perform 1 from public.locations where id=unit.location_id and active and archived_at is null for share;
  if not found then raise exception 'UNAVAILABLE';end if;
  update public.part_instances set logistics='installed',aircraft_id=(d->>'aircraft_id')::uuid,position=btrim(d->>'position'),location_id=null where id=unit.id;
 elsif action in ('component_remove','component_replace') then
  perform 1 from public.locations where id=(d->>'destination_id')::uuid and active and archived_at is null for share;
  if not found or d->>'condition' not in ('pending','unserviceable','quarantine','scrap') then raise exception 'INVALID_OPERATION';end if;
  if action='component_replace' then
   select * into replacement from public.part_instances where id=(d->>'replacement_id')::uuid;
   if not found or replacement.archived_at is not null or replacement.version is distinct from (d->>'replacement_version')::int or replacement.logistics<>'stored' or replacement.condition<>'serviceable' or replacement.documentation<>'complete' then raise exception 'UNAVAILABLE';end if;
   perform 1 from public.locations where id=replacement.location_id and active and archived_at is null for share;
   if not found then raise exception 'UNAVAILABLE';end if;
  end if;
  update public.part_instances set logistics='stored',location_id=(d->>'destination_id')::uuid,aircraft_id=null,position=null,condition=d->>'condition',documentation='pending' where id=unit.id;
  if action='component_replace' then
   update public.part_instances set logistics='installed',aircraft_id=ep.aircraft_id,position=ep.position,location_id=null where id=replacement.id;
  end if;
 elsif action='component_photo' then
  -- Exact installation is part of the confirmed hash; never silently attach to a different visit.
  if (d->>'installation_id')::uuid is distinct from ep.id then raise exception 'CONFLICT';end if;
  if d->>'mime_type' not in ('image/jpeg','image/png') or not (coalesce((d->>'size_bytes')::bigint,0) between 1 and 4194304) or coalesce(d->>'sha256','') !~ '^[a-f0-9]{64}$' or coalesce(d->>'object_path','') !~ ('^'||(d->>'document_id')||'/[a-f0-9]{64}/[A-Za-z0-9_-]{43}$') then raise exception 'INVALID_OPERATION';end if;
  doc:=(d->>'document_id')::uuid;
  insert into public.documents(id,name,category,notes) values(doc,'Fotografia do componente '||unit.serial_number,'component_photo',d->>'caption');
  insert into public.document_links(document_id,entity,entity_id) values(doc,'part_instances',unit.id);
  insert into public.document_versions(document_id,revision,object_path,mime_type,size_bytes,sha256,mechanic_id) values(doc,1,d->>'object_path',d->>'mime_type',(d->>'size_bytes')::bigint,d->>'sha256',actor) returning id into ver;
  insert into public.component_photos(part_id,installation_id,document_version_id,mechanic_id,caption,kind) values(unit.id,ep.id,ver,actor,d->>'caption',d->>'kind') returning * into photo;
  if ep.id is not null and ep.main_photo_id is null then update public.component_installations set main_photo_id=photo.id where id=ep.id;end if;
  result:=jsonb_build_object('object_path',d->>'object_path','id',photo.id);
 elsif action in ('component_photo_edit','component_main_photo') then
  select * into photo from public.component_photos where id=(d->>'photo_id')::uuid and part_id=unit.id for update;
  if not found then raise exception 'NOT_FOUND';end if;
  if action='component_photo_edit' then
   if photo.version is distinct from (d->>'photo_version')::int then raise exception 'CONFLICT';end if;
   update public.component_photos set caption=d->>'caption' where id=photo.id;
  else
   if ep.id is null or photo.installation_id is distinct from ep.id then raise exception 'CONFLICT';end if;
   update public.component_installations set main_photo_id=photo.id where id=ep.id;
  end if;
 end if;
 -- Bump the shared unit version for photo/metadata changes too: stale forms cannot race replacements.
 if action not in ('component_install','component_remove','component_replace') then update public.part_instances set updated_at=now() where id=unit.id;end if;
 perform set_config('app.component_context','',true);
 return coalesce(result,jsonb_build_object('id',unit.id,'replacement_id',replacement.id));
end$$;
-- Keep legacy permissions, device checks and idempotency; add only the new dispatch branch.
do $migration$declare f regprocedure; body text; marker text:=' if action in (''create'',''update'',''archive'') then';begin
 f:=coalesce(to_regprocedure('public.run_operation_legacy(uuid,uuid,uuid,text,jsonb)'),to_regprocedure('public.run_operation(uuid,uuid,uuid,text,jsonb)'));
 select pg_get_functiondef(f) into body;
 if strpos(body,marker)=0 then raise exception 'Unknown operation layout';end if;
 body:=replace(body,marker,' if action in (''component_profile'',''component_install'',''component_remove'',''component_replace'',''component_photo'',''component_photo_edit'',''component_main_photo'') then result:=public.component_operation(action,data); elsif action in (''create'',''update'',''archive'') then');
 execute body;
end $migration$;
create function public.list_components(p_aircraft uuid default null,p_q text default '',p_state text default 'installed',p_page int default 1,p_group text default 'system') returns jsonb language sql stable set search_path='' as $$
 with matches as (
 select i.id,i.version,i.serial_number,i.logistics,i.condition,i.documentation,i.location_id,i.aircraft_id,i.position,i.created_at,p.part_number,p.manufacturer,
 coalesce(cp.name,p.name) as name,coalesce(cp.category,p.category) as category,cp.internal_code,cp.ata,cp.system,cp.subsystem,cp.model,cp.expires_at,
 a.registration,l.name as location,e.id as installation_id,e.installed_at,e.created_at as registered_at,e.legacy,e.main_photo_id,
 case when v.scan_status='clean' then v.id end as photo_version_id
 from public.part_instances i join public.part_catalog p on p.id=i.catalog_id
 left join public.component_profiles cp on cp.id=i.id left join public.aircraft a on a.id=i.aircraft_id left join public.locations l on l.id=i.location_id
 left join public.component_installations e on e.part_id=i.id and e.closed_at is null
 left join public.component_photos ph on ph.id=e.main_photo_id left join public.document_versions v on v.id=ph.document_version_id
 where i.archived_at is null
 and (p_aircraft is null or i.aircraft_id=p_aircraft or (p_state in ('removed','all') and exists(select 1 from public.component_installations h where h.part_id=i.id and h.aircraft_id=p_aircraft)))
 and (p_state='all' or (p_state='stock' and p.archived_at is null and i.logistics='stored' and i.condition='serviceable' and i.documentation='complete' and l.active and l.archived_at is null and (cp.expires_at is null or cp.expires_at>=(now() at time zone 'America/Sao_Paulo')::date)) or (p_state='installed' and i.logistics='installed' and (p_aircraft is null or i.aircraft_id=p_aircraft)) or (p_state='removed' and exists(select 1 from public.component_installations h where h.part_id=i.id and h.closed_at is not null and (p_aircraft is null or h.aircraft_id=p_aircraft))))
 and (coalesce(p_q,'')='' or strpos(lower(concat_ws(' ',coalesce(cp.name,p.name),p.part_number,i.serial_number,p.manufacturer,cp.internal_code,cp.ata,cp.system,cp.subsystem,i.position,a.registration)),lower(left(p_q,100)))>0
 or exists(select 1 from public.component_installations h join public.aircraft ha on ha.id=h.aircraft_id where h.part_id=i.id and strpos(lower(ha.registration),lower(left(p_q,100)))>0))
 ), paged as (
 select * from matches order by case p_group when 'category' then category when 'ata' then ata when 'position' then position else system end nulls last,name,id
 offset (greatest(1,least(coalesce(p_page,1),10000))-1)*25 limit 25)
 select jsonb_build_object('rows',coalesce((select jsonb_agg(paged) from paged),'[]'::jsonb),'count',(select count(*) from matches));
$$;
revoke all on function public.list_components(uuid,text,text,int,text) from public,anon,authenticated;
grant execute on function public.list_components(uuid,text,text,int,text) to service_role;
revoke all on function public.component_operation(text,jsonb),public.component_transition() from public,anon,authenticated,service_role;
notify pgrst,'reload schema';
commit;
