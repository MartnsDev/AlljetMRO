begin;
-- Extend the existing serialized unit; do not create another stock balance.
alter table public.part_instances
 add column location_detail text check(location_detail is null or length(location_detail)<=1000),
 add column location_key uuid not null default gen_random_uuid(),
 add column location_snapshot jsonb not null default '{}'::jsonb,
 add column linked_aircraft_id uuid references public.aircraft,
 add column responsible_mechanic_id uuid references public.mechanics,
 add column work_status text not null default 'not_informed' check(work_status in ('not_informed','in_maintenance','in_inspection'));
alter table public.component_photos add column location_key uuid, add column location_snapshot jsonb not null default '{}'::jsonb;
create index part_linked_aircraft on public.part_instances(linked_aircraft_id) where archived_at is null;
create index part_responsible on public.part_instances(responsible_mechanic_id);
create index part_location_latest_photo on public.component_photos(part_id,location_key,kind,created_at desc,id desc);
create table public.part_revisions(
 id uuid primary key default gen_random_uuid(), part_id uuid not null references public.part_instances,
 revision integer not null check(revision>0), operation_id uuid, actor_id uuid references public.mechanics,
 actor_name text, reason text not null, source text not null, created_at timestamptz not null default clock_timestamp(),
 before_data jsonb, after_data jsonb not null, changed_fields text[] not null,
 unique(part_id,revision)
);
create index part_revision_operation on public.part_revisions(part_id,operation_id,revision);
create index part_revision_created on public.part_revisions(part_id,created_at desc,revision desc);
alter table public.part_revisions enable row level security;
revoke all on public.part_revisions from public,anon,authenticated,service_role;
grant select on public.part_revisions to service_role;

create function public.part_location_context(u jsonb) returns jsonb language sql set search_path='' as $$
 with recursive branch as (
 select l.id,l.name,l.code,l.kind,l.parent_id,array[l.id] as visited,0 as depth
 from public.locations l where l.id=coalesce((u->>'location_id')::uuid,(select location_id from public.aircraft where id=(u->>'aircraft_id')::uuid))
 union all select p.id,p.name,p.code,p.kind,p.parent_id,b.visited||p.id,b.depth+1
 from branch b join public.locations p on p.id=b.parent_id
 where not p.id=any(b.visited) and b.depth<100
 )
 select jsonb_build_object('location_id',u->'location_id','aircraft_id',u->'aircraft_id',
 'position',u->'position','logistics',u->'logistics',
 'path',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'code',code,'kind',kind) order by depth desc) from branch),'[]'::jsonb),
 'detail',u->'location_detail','label',concat_ws(' · ',coalesce((select string_agg(name,' › ' order by depth desc) from branch),
 (select registration from public.aircraft where id=(u->>'aircraft_id')::uuid),'Local não informado'),nullif(btrim(u->>'location_detail'),'')),
 'aircraft_registration',(select registration from public.aircraft where id=(u->>'aircraft_id')::uuid));
$$;
create function public.part_snapshot(p_part uuid) returns jsonb language sql set search_path='' as $$
 select jsonb_build_object(
 'unit',to_jsonb(i)-array['version','updated_at','location_snapshot'],
 'catalog',to_jsonb(p),'profile',coalesce((select to_jsonb(cp)-array['version','created_at','updated_at'] from public.component_profiles cp where cp.id=i.id),'{}'::jsonb),
 'location',public.part_location_context(to_jsonb(i)),
 'responsible_name',(select name from public.mechanics where id=i.responsible_mechanic_id),
 'linked_registration',(select registration from public.aircraft where id=coalesce(i.linked_aircraft_id,i.aircraft_id)),
 'photos',coalesce((select jsonb_agg(jsonb_build_object('id',ph.id,'document_version_id',ph.document_version_id,'caption',ph.caption,'kind',ph.kind,'created_at',ph.created_at,'location_key',ph.location_key,'location',ph.location_snapshot) order by ph.created_at desc,ph.id desc) from public.component_photos ph where ph.part_id=i.id),'[]'::jsonb),
 'documents',coalesce((select jsonb_agg(jsonb_build_object('link_id',dl.id,'id',d.id,'name',d.name,'category',d.category,'expires_at',d.expires_at,'archived_at',d.archived_at) order by dl.id) from public.document_links dl join public.documents d on d.id=dl.document_id where dl.entity='part_instances' and dl.entity_id=i.id and dl.archived_at is null),'[]'::jsonb))
 from public.part_instances i join public.part_catalog p on p.id=i.catalog_id where i.id=p_part;
$$;
-- Existing rows get an honest initial snapshot; no previous movement/photo location is invented.
insert into public.part_revisions(part_id,revision,reason,source,after_data,changed_fields)
 select id,1,'Estado existente no início da rastreabilidade; histórico anterior permanece na auditoria.','baseline',public.part_snapshot(id),array['cadastro']
 from public.part_instances;

create function public.capture_part_revision(p_part uuid,p_source text) returns void language plpgsql security definer set search_path='' as $$
 declare previous public.part_revisions; current_data jsonb; sid uuid; actor uuid; actor_label text; op uuid; fields text[];begin
 perform 1 from public.part_instances where id=p_part for update;if not found then return;end if;
 sid:=nullif(current_setting('app.session_id',true),'')::uuid;
 select s.mechanic_id,m.name into actor,actor_label from public.access_sessions s join public.mechanics m on m.id=s.mechanic_id
 where s.id=sid and s.revoked_at is null and s.expires_at>now() and m.active;
 op:=nullif(current_setting('app.operation_id',true),'')::uuid;
 if actor is null or op is null then raise exception 'FORBIDDEN';end if;
 current_data:=public.part_snapshot(p_part);
 select * into previous from public.part_revisions where part_id=p_part order by revision desc limit 1;
 if previous.after_data is not distinct from current_data then return;end if;
 select coalesce(array_agg(k order by k),'{}'::text[]) into fields from jsonb_object_keys(current_data) k where previous.after_data->k is distinct from current_data->k;
 insert into public.part_revisions(part_id,revision,operation_id,actor_id,actor_name,reason,source,before_data,after_data,changed_fields)
 values(p_part,coalesce(previous.revision,0)+1,op,actor,actor_label,coalesce(nullif(current_setting('app.reason',true),''),'Alteração registrada'),p_source,previous.after_data,current_data,fields);
 end$$;
create function public.part_revision_trigger() returns trigger language plpgsql security definer set search_path='' as $$
 declare ids uuid[];p uuid;begin
 if TG_TABLE_NAME='part_instances' then ids:=array[NEW.id];
 elsif TG_TABLE_NAME='component_profiles' then ids:=array[NEW.id];
 elsif TG_TABLE_NAME='component_photos' then ids:=array[NEW.part_id];
 elsif TG_TABLE_NAME='document_links' then
  ids:=array[case when NEW.entity='part_instances' then NEW.entity_id end,case when TG_OP='UPDATE' and OLD.entity='part_instances' then OLD.entity_id end];
 elsif TG_TABLE_NAME='part_catalog' then select array_agg(id order by id) into ids from public.part_instances where catalog_id=NEW.id;
 elsif TG_TABLE_NAME='documents' then select array_agg(entity_id order by entity_id) into ids from public.document_links where document_id=NEW.id and entity='part_instances';
 elsif TG_TABLE_NAME='aircraft' then select array_agg(id order by id) into ids from public.part_instances where aircraft_id=NEW.id or linked_aircraft_id=NEW.id;
 end if;
 for p in select distinct x from unnest(ids) x where x is not null order by x loop
 if TG_TABLE_NAME='aircraft' then update public.part_instances set updated_at=now() where id=p and aircraft_id=NEW.id;end if;
 perform public.capture_part_revision(p,TG_TABLE_NAME);end loop;
 return NEW;end$$;
create function public.part_location_guard() returns trigger language plpgsql set search_path='' as $$
 declare context jsonb;begin
 if NEW.logistics='installed' then
 if NEW.work_status in ('in_maintenance','in_inspection') then raise exception 'UNAVAILABLE';end if;
 NEW.linked_aircraft_id:=NEW.aircraft_id;end if;
 context:=public.part_location_context(to_jsonb(NEW));
 if TG_OP='INSERT' then
  NEW.location_key:=gen_random_uuid();
  if NEW.responsible_mechanic_id is null then select mechanic_id into NEW.responsible_mechanic_id from public.access_sessions where id=nullif(current_setting('app.session_id',true),'')::uuid;end if;
 elsif (NEW.location_id,NEW.aircraft_id,NEW.position,NEW.logistics) is distinct from (OLD.location_id,OLD.aircraft_id,OLD.position,OLD.logistics)
 or (OLD.location_snapshot<>'{}'::jsonb and context is distinct from OLD.location_snapshot) then NEW.location_key:=gen_random_uuid();
 elsif NEW.location_key is distinct from OLD.location_key then raise exception 'FORBIDDEN';end if;
 NEW.location_snapshot:=context;return NEW;end$$;
create trigger a_part_location_context before insert or update on public.part_instances for each row execute function public.part_location_guard();
create function public.part_photo_context() returns trigger language plpgsql set search_path='' as $$
 declare u public.part_instances;actor uuid;begin
 select * into u from public.part_instances where id=NEW.part_id for share;
 select s.mechanic_id into actor from public.access_sessions s join public.mechanics m on m.id=s.mechanic_id where s.id=nullif(current_setting('app.session_id',true),'')::uuid and s.revoked_at is null and s.expires_at>now() and m.active;
 if actor is null then raise exception 'FORBIDDEN';end if;
 NEW.created_at:=clock_timestamp();NEW.mechanic_id:=actor;NEW.location_key:=u.location_key;NEW.location_snapshot:=public.part_location_context(to_jsonb(u));return NEW;end$$;
create trigger a_part_photo_context before insert on public.component_photos for each row execute function public.part_photo_context();
-- A renamed/reparented container refreshes its descendants without losing their old path snapshots.
create function public.part_container_changed() returns trigger language plpgsql set search_path='' as $$
 declare p uuid;begin
 if (NEW.name,NEW.code,NEW.parent_id,NEW.kind) is not distinct from (OLD.name,OLD.code,OLD.parent_id,OLD.kind) then return NEW;end if;
 for p in with recursive descendants as (
 select NEW.id as id,array[NEW.id] as visited union all select l.id,d.visited||l.id from descendants d join public.locations l on l.parent_id=d.id where not l.id=any(d.visited)
 ) select i.id from public.part_instances i where i.location_id in(select id from descendants) or i.aircraft_id in(select id from public.aircraft where location_id in(select id from descendants)) order by i.id
 loop update public.part_instances set updated_at=now() where id=p;end loop;
 return NEW;end$$;
create trigger part_container_history after update on public.locations for each row execute function public.part_container_changed();
create trigger part_revision_unit after insert or update on public.part_instances for each row execute function public.part_revision_trigger();
create trigger part_revision_profile after insert or update on public.component_profiles for each row execute function public.part_revision_trigger();
create trigger part_revision_photo after insert or update on public.component_photos for each row execute function public.part_revision_trigger();
create trigger part_revision_link after insert or update on public.document_links for each row execute function public.part_revision_trigger();
create trigger part_revision_catalog after update on public.part_catalog for each row execute function public.part_revision_trigger();
create trigger part_revision_document after update on public.documents for each row execute function public.part_revision_trigger();
create trigger part_revision_aircraft after update on public.aircraft for each row execute function public.part_revision_trigger();
create trigger immutable_part_revisions before update or delete on public.part_revisions for each row execute function public.no_audit_rewrite();
create trigger no_truncate_part_revisions before truncate on public.part_revisions for each statement execute function public.no_audit_rewrite();
revoke all on function public.part_location_context(jsonb),public.part_snapshot(uuid),public.capture_part_revision(uuid,text),public.part_revision_trigger(),public.part_location_guard(),public.part_photo_context(),public.part_container_changed() from public,anon,authenticated,service_role;
-- SELECT-only helpers are called by the authenticated server through explicit RPCs below.
create function public.part_tracking_snapshot(p_part uuid) returns jsonb language sql security definer set search_path='' as $$select jsonb_set(public.part_snapshot(p_part),'{unit,version}',to_jsonb((select version from public.part_instances where id=p_part)))$$;
revoke all on function public.part_tracking_snapshot(uuid) from public,anon,authenticated;
grant execute on function public.part_tracking_snapshot(uuid) to service_role;
commit;
notify pgrst,'reload schema';
