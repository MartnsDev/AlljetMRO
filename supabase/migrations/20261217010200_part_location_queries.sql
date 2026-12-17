begin;
create or replace function public.list_components(p_aircraft uuid default null,p_q text default '',p_state text default 'installed',p_page int default 1,p_group text default 'system') returns jsonb language sql security definer set search_path='' as $$
 with matches as (
 select i.id,i.version,i.serial_number,i.logistics,i.condition,i.documentation,i.location_id,i.aircraft_id,i.position,i.created_at,p.part_number,p.manufacturer,
 coalesce(cp.name,p.name) as name,coalesce(cp.category,p.category) as category,cp.internal_code,cp.ata,cp.system,cp.subsystem,cp.model,cp.expires_at,
 a.registration,place.data->>'label' as location,e.id as installation_id,e.installed_at,e.created_at as registered_at,e.legacy,e.main_photo_id,
 case when v.scan_status='clean' then v.id end as photo_version_id,
 v.scan_status as photo_status,ph.created_at as photo_created_at,
 case when lv.scan_status='clean' then lv.id end as location_photo_version_id,
 lv.scan_status as location_photo_status,lp.created_at as location_photo_created_at,
 i.work_status,i.location_key,i.linked_aircraft_id,p.archived_at as catalog_archived_at,
 (select name from public.mechanics where id=i.responsible_mechanic_id) as responsible_name,
 (select registration from public.aircraft where id=i.linked_aircraft_id) as linked_registration,
 coalesce(case when r.operation_id is not null then r.created_at end,i.updated_at) as last_updated_at,r.actor_name as last_actor_name
 from public.part_instances i join public.part_catalog p on p.id=i.catalog_id
 left join public.component_profiles cp on cp.id=i.id left join public.aircraft a on a.id=i.aircraft_id left join public.locations l on l.id=i.location_id
 left join public.component_installations e on e.part_id=i.id and e.closed_at is null
 left join lateral(select public.part_location_context(to_jsonb(i)) as data) place on true
 left join lateral(select * from public.component_photos where part_id=i.id and kind<>'location' order by created_at desc,id desc limit 1) ph on true
 left join public.document_versions v on v.id=ph.document_version_id
 left join lateral(select * from public.component_photos where part_id=i.id and kind='location' and location_key=i.location_key and location_snapshot->'path'=place.data->'path' order by created_at desc,id desc limit 1) lp on true
 left join public.document_versions lv on lv.id=lp.document_version_id
 left join lateral(select created_at,actor_name,operation_id from public.part_revisions where part_id=i.id order by revision desc limit 1) r on true
 where i.archived_at is null
 and (p_aircraft is null or i.aircraft_id=p_aircraft or i.linked_aircraft_id=p_aircraft or (p_state in ('removed','all') and exists(select 1 from public.component_installations h where h.part_id=i.id and h.aircraft_id=p_aircraft)))
 and (p_state='all' or (p_state='stock' and i.work_status='not_informed' and p.archived_at is null and i.logistics='stored' and i.condition='serviceable' and i.documentation='complete' and l.active and l.archived_at is null and (cp.expires_at is null or cp.expires_at>=(now() at time zone 'America/Sao_Paulo')::date)) or (p_state='installed' and i.logistics='installed' and (p_aircraft is null or i.aircraft_id=p_aircraft)) or (p_state='removed' and exists(select 1 from public.component_installations h where h.part_id=i.id and h.closed_at is not null and (p_aircraft is null or h.aircraft_id=p_aircraft))))
 and (coalesce(p_q,'')='' or strpos(lower(concat_ws(' ',coalesce(cp.name,p.name),p.part_number,i.serial_number,p.manufacturer,cp.internal_code,cp.ata,cp.system,cp.subsystem,i.position,a.registration,place.data->>'label',(select registration from public.aircraft where id=i.linked_aircraft_id))),lower(left(p_q,100)))>0
 or exists(select 1 from public.component_installations h join public.aircraft ha on ha.id=h.aircraft_id where h.part_id=i.id and strpos(lower(ha.registration),lower(left(p_q,100)))>0))
 ), paged as (
 select * from matches order by case when p_group='recent' then last_updated_at end desc nulls last,case p_group when 'category' then category when 'ata' then ata when 'position' then position else system end nulls last,name,id
 offset (greatest(1,least(coalesce(p_page,1),10000))-1)*25 limit 25)
 select jsonb_build_object('rows',coalesce((select jsonb_agg(paged) from paged),'[]'::jsonb),'count',(select count(*) from matches));
$$;

revoke all on function public.list_components(uuid,text,text,int,text) from public,anon,authenticated;
grant execute on function public.list_components(uuid,text,text,int,text) to service_role;
create function public.part_location_options(p_q text default '',p_page int default 1) returns jsonb language sql security definer set search_path='' as $$
 with matches as (
 select l.id,l.name,l.code,l.kind,public.part_location_context(jsonb_build_object('location_id',l.id))->>'label' as label
 from public.locations l where l.active and l.archived_at is null
 ), filtered as(select * from matches where coalesce(p_q,'')='' or strpos(lower(label||' '||code),lower(left(p_q,100)))>0),
 paged as(select * from filtered order by label,id offset (greatest(1,least(coalesce(p_page,1),10000))-1)*25 limit 25)
 select jsonb_build_object('count',(select count(*) from filtered),'rows',coalesce((select jsonb_agg(paged) from paged),'[]'));
 $$;
revoke all on function public.part_location_options(text,int) from public,anon,authenticated;
grant execute on function public.part_location_options(text,int) to service_role;
create function public.part_tracking_version() returns integer language sql set search_path='' as $$select 1$$;
revoke all on function public.part_tracking_version() from public,anon,authenticated;
grant execute on function public.part_tracking_version() to service_role;
commit;
notify pgrst,'reload schema';
