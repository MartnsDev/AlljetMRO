begin;
create function public.part_tracking_operation(action text,d jsonb) returns jsonb language plpgsql set search_path='' as $$
 declare u public.part_instances; catalog public.part_catalog; ep public.component_installations;
 p jsonb:=coalesce(d->'profile','{}'); ph jsonb; result jsonb; actor uuid; target uuid; linked uuid;
 doc uuid; new_part uuid:=gen_random_uuid(); ver int; op uuid:=nullif(current_setting('app.operation_id',true),'')::uuid;
 paths jsonb:='[]'; prior_context text:=current_setting('app.component_context',true);begin
 select s.mechanic_id into actor from public.access_sessions s join public.mechanics m on m.id=s.mechanic_id
 where s.id=nullif(current_setting('app.session_id',true),'')::uuid and s.revoked_at is null and s.expires_at>now() and m.active;
 if actor is null or op is null or action not in ('part_register','part_location_update') then raise exception 'FORBIDDEN';end if;
 if coalesce(length(btrim(current_setting('app.reason',true))),0)<3 then raise exception 'INVALID_OPERATION';end if;
 if jsonb_typeof(d->'photos') is distinct from 'array' then raise exception 'INVALID_OPERATION';end if;
 if jsonb_array_length(d->'photos')>4 then raise exception 'INVALID_OPERATION';end if;
 if (select coalesce(sum((x->>'size_bytes')::bigint),0) from jsonb_array_elements(d->'photos') x)>4194304 then raise exception 'INVALID_OPERATION';end if;
 if (select count(distinct x->>'document_id') from jsonb_array_elements(d->'photos') x)<>jsonb_array_length(d->'photos') then raise exception 'INVALID_OPERATION';end if;
 target:=nullif(d->>'location_id','')::uuid;linked:=nullif(d->>'linked_aircraft_id','')::uuid;
 if target is not null then
  perform 1 from public.locations where id=target and active and archived_at is null for share;
  if not found then raise exception 'PART_LOCATION_INVALID';end if;
 end if;
 if linked is not null then perform 1 from public.aircraft where id=linked and archived_at is null for share;if not found then raise exception 'PART_REFERENCE_INVALID';end if;end if;
 if d->>'responsible_mechanic_id' is not null then perform 1 from public.mechanics where id=(d->>'responsible_mechanic_id')::uuid and active for share;if not found then raise exception 'PART_REFERENCE_INVALID';end if;end if;
 if action='part_register' then
  if length(btrim(coalesce(d->>'name',''))) not between 1 and 200 or length(btrim(coalesce(d->>'part_number',''))) not between 1 and 200
  or length(btrim(coalesce(d->>'serial_number',''))) not between 1 and 200 then raise exception 'INVALID_OPERATION';end if;
  perform pg_advisory_xact_lock(hashtextextended('part-register:'||lower(btrim(d->>'part_number'))||':'||lower(btrim(coalesce(d->>'manufacturer',''))),0));
  select * into catalog from public.part_catalog where lower(btrim(part_number))=lower(btrim(d->>'part_number')) and lower(btrim(coalesce(manufacturer,'')))=lower(btrim(coalesce(d->>'manufacturer',''))) for share;
  if found and catalog.archived_at is not null then raise exception 'PART_REFERENCE_INVALID';end if;
  if catalog.id is null then insert into public.part_catalog(name,part_number,manufacturer,unit,minimum_stock)
   values(btrim(d->>'name'),btrim(d->>'part_number'),nullif(btrim(d->>'manufacturer'),''),'un',0) returning * into catalog;end if;
  if d->>'initial_state'='installed' then
   if target is not null or linked is null or (d->>'installed_at')::date is null or (d->>'installed_at')::date>(now() at time zone 'America/Sao_Paulo')::date then raise exception 'INVALID_OPERATION';end if;
   if d->>'work_order_id' is not null then
    perform 1 from public.work_orders where id=(d->>'work_order_id')::uuid and aircraft_id=linked and archived_at is null and status not in ('administratively_complete','cancelled') for share;
    if not found then raise exception 'COMPONENT_WORK_ORDER';end if;
   end if;
   perform set_config('app.component_context',jsonb_build_object('register_part_id',new_part,'installed_at',d->>'installed_at','work_order_id',d->>'work_order_id')::text,true);
  elsif d->>'initial_state' is distinct from 'stored' or target is null then raise exception 'PART_LOCATION_INVALID';end if;
  insert into public.part_instances(id,catalog_id,serial_number,location_id,location_detail,condition,documentation,linked_aircraft_id,responsible_mechanic_id,work_status,logistics,aircraft_id,position)
  values(new_part,catalog.id,btrim(d->>'serial_number'),target,nullif(btrim(d->>'location_detail'),''),d->>'condition',d->>'documentation',linked,coalesce((d->>'responsible_mechanic_id')::uuid,actor),coalesce(d->>'work_status','not_informed'),
   case when d->>'initial_state'='installed' then 'installed' else 'stored' end,case when d->>'initial_state'='installed' then linked end,case when d->>'initial_state'='installed' then btrim(d->>'position') end) returning * into u;
  perform set_config('app.component_context',coalesce(prior_context,''),true);
 else
  select * into u from public.part_instances where id=(d->>'part_id')::uuid and archived_at is null for update;
  if not found then raise exception 'NOT_FOUND';end if;
  if u.version is distinct from (d->>'version')::int then raise exception 'CONFLICT';end if;
  select * into ep from public.component_installations where part_id=u.id and closed_at is null for update;
  if (d->>'installation_id')::uuid is distinct from ep.id then raise exception 'CONFLICT';end if;
  if u.logistics in ('external','transit') then raise exception 'PART_EXTERNAL_CUSTODY';end if;
  if target is null then raise exception 'PART_LOCATION_INVALID';end if;
  if (u.location_id is distinct from target or nullif(btrim(u.location_detail),'') is distinct from nullif(btrim(d->>'location_detail'),'') or u.logistics='installed') and (not exists(select 1 from jsonb_array_elements(d->'photos') x where x->>'kind'='location') or not exists(select 1 from jsonb_array_elements(d->'photos') x where x->>'kind'<>'location')) then raise exception 'PART_LOCATION_PHOTO_REQUIRED';end if;
  if u.logistics='installed' then
   if d->>'removed_at' is null or d->>'condition' not in ('pending','unserviceable','quarantine','scrap') then raise exception 'INVALID_OPERATION';end if;
   perform public.component_operation('component_remove',jsonb_build_object('part_id',u.id,'version',u.version,'installation_id',ep.id,'removed_at',d->>'removed_at','destination_id',target,'condition',d->>'condition','work_order_id',d->>'work_order_id'));
  end if;
  update public.part_instances set location_id=target,location_detail=nullif(btrim(d->>'location_detail'),''),aircraft_id=null,position=null,logistics='stored',
   condition=d->>'condition',documentation=case when u.logistics in ('installed','unknown') then 'pending' else d->>'documentation' end,
   linked_aircraft_id=linked,responsible_mechanic_id=coalesce((d->>'responsible_mechanic_id')::uuid,actor),work_status=d->>'work_status'
   where id=u.id;
 end if;
 if action='part_register' and (
  not exists(select 1 from jsonb_array_elements(d->'photos') x where x->>'kind'='location')
  or not exists(select 1 from jsonb_array_elements(d->'photos') x where x->>'kind'<>'location')
 ) then raise exception 'PART_LOCATION_PHOTO_REQUIRED';end if;
 -- Profile/history use the existing component and evidence validation.
 if action='part_location_update' then p:=coalesce((select to_jsonb(cp)-array['id','version','created_at','updated_at'] from public.component_profiles cp where cp.id=u.id),'{}')||p;end if;
 p:=p||jsonb_build_object('name',d->>'name');
 if d?'description' then p:=p||jsonb_build_object('description',d->'description');end if;
 if d?'notes' then p:=p||jsonb_build_object('notes',d->'notes');end if;
 if p->>'evidence_document_id' is not null and action='part_register' then
  perform 1 from public.documents where id=(p->>'evidence_document_id')::uuid and archived_at is null for share;
  if not found then raise exception 'COMPONENT_EVIDENCE';end if;
  insert into public.document_links(document_id,entity,entity_id) values((p->>'evidence_document_id')::uuid,'part_instances',u.id);
 end if;
 select version into ver from public.part_instances where id=u.id;
 perform public.component_operation('component_profile',jsonb_build_object('part_id',u.id,'version',ver,'profile',p));
 for ph in select * from jsonb_array_elements(d->'photos') loop
  doc:=(ph->>'document_id')::uuid;
  if ph->>'object_path' !~ ('^'||doc||'/'||encode(public.digest(op::text,'sha256'),'hex')||'/[A-Za-z0-9_-]{43}$') then raise exception 'INVALID_OPERATION';end if;
  select version into ver from public.part_instances where id=u.id;
  select * into ep from public.component_installations where part_id=u.id and closed_at is null;
  result:=public.component_operation('component_photo',ph||jsonb_build_object('part_id',u.id,'version',ver,'installation_id',ep.id));
  paths:=paths||jsonb_build_array(result->>'object_path');
 end loop;
 select version into ver from public.part_instances where id=u.id;
 return jsonb_build_object('id',u.id,'version',ver,'object_paths',paths);
 end$$;
-- Initial installed registration has no fictitious storage location. The existing transition
-- trigger validates the aircraft/position/condition and creates its formal installation episode.
-- Only this internal, non-executable handler can set the per-unit registration context.
do $identity$declare body text;marker text:=$location$  perform 1 from public.locations where id=new.location_id and active and archived_at is null for share;
  if not found then raise exception 'PART_REFERENCE_INVALID';end if;$location$;begin
 select pg_get_functiondef('public.guard_part_identity()'::regprocedure) into body;
 if strpos(body,marker)=0 then raise exception 'Unknown identity guard layout';end if;
 body:=replace(body,marker,'  if not coalesce((new.logistics=''installed'' and new.location_id is null and coalesce(nullif(current_setting(''app.component_context'',true),''''),''{}'')::jsonb->>''register_part_id''=new.id::text),false) then '||marker||' end if;');
 execute body;
end$identity$;
revoke all on function public.part_tracking_operation(text,jsonb) from public,anon,authenticated,service_role;
do $migration$declare f regprocedure;body text;marker text:=' if action in (''component_profile''';begin
 f:=to_regprocedure('public.run_operation_legacy(uuid,uuid,uuid,text,jsonb)');
 if f is null then raise exception 'Security boundary required';end if;
 select pg_get_functiondef(f) into body;
 if strpos(body,marker)=0 then raise exception 'Unknown component operation layout';end if;
 body:=replace(body,marker,' if action in (''part_register'',''part_location_update'') then result:=public.part_tracking_operation(action,data); elsif action in (''component_profile''');
 execute body;
 end$migration$;
-- Read-only RPCs are for the server; browser roles receive no table/function privileges.
create function public.part_revision_list(p_part uuid,p_page int default 1) returns jsonb language sql security definer set search_path='' as $$
 with groups as(select coalesce(operation_id,id) as op,min(revision) as first,max(revision) as last from public.part_revisions where part_id=p_part group by coalesce(operation_id,id)),
 paged as(select * from groups order by last desc offset (greatest(1,least(coalesce(p_page,1),10000))-1)*25 limit 25)
 select jsonb_build_object('count',(select count(*) from groups),'rows',coalesce((select jsonb_agg(jsonb_build_object('revision',b.revision,'first_revision',a.revision,'created_at',b.created_at,'actor',b.actor_name,'reason',b.reason,'source',b.source,'before_location',a.before_data->'location','after_location',b.after_data->'location','changed_fields',(select coalesce(jsonb_agg(distinct k),'[]') from public.part_revisions r cross join unnest(r.changed_fields) k where r.part_id=p_part and r.revision between a.revision and b.revision)) order by b.revision desc)
 from paged g join public.part_revisions a on a.part_id=p_part and a.revision=g.first join public.part_revisions b on b.part_id=p_part and b.revision=g.last),'[]'));
 $$;
create function public.part_revision_detail(p_part uuid,p_revision int) returns jsonb language sql security definer set search_path='' as $$
 with selected as(select coalesce(operation_id,id) as op from public.part_revisions where part_id=p_part and revision=p_revision),
 bounds as(select min(revision) first,max(revision) last from public.part_revisions where part_id=p_part and coalesce(operation_id,id)=(select op from selected))
 select jsonb_build_object('revision',b.revision,'before',a.before_data,'after',b.after_data,'actor',b.actor_name,'reason',b.reason,'created_at',b.created_at)
 from bounds g join public.part_revisions a on a.part_id=p_part and a.revision=g.first join public.part_revisions b on b.part_id=p_part and b.revision=g.last;
 $$;
revoke all on function public.part_revision_list(uuid,int),public.part_revision_detail(uuid,int) from public,anon,authenticated;
grant execute on function public.part_revision_list(uuid,int),public.part_revision_detail(uuid,int) to service_role;
commit;
notify pgrst,'reload schema';
