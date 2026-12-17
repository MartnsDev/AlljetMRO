-- Isolated integration tests; all edits use the confirmed boundary.
create function tests.tracked(action text,d jsonb) returns jsonb language plpgsql as $$
declare op uuid:=gen_random_uuid(); photos jsonb;begin
 select coalesce(jsonb_agg(p||jsonb_build_object('object_path',(p->>'document_id')||'/'||encode(public.digest(op::text,'sha256'),'hex')||'/'||repeat('x',43))),'[]') into photos from jsonb_array_elements(coalesce(d->'photos','[]')) p;
 return tests.call(jsonb_build_object('action',action,'data',d||jsonb_build_object('photos',photos),'reason','Rastreabilidade localização TESTE'),op);
end$$;
create function tests.tracking_photos() returns jsonb language sql as $$
select jsonb_build_array(
 jsonb_build_object('document_id',gen_random_uuid(),'caption','Peça inicial','kind','general','sha256',repeat('a',64),'mime_type','image/jpeg','size_bytes',100),
 jsonb_build_object('document_id',gen_random_uuid(),'caption','Local inicial','kind','location','sha256',repeat('b',64),'mime_type','image/jpeg','size_bytes',100));
$$;
select tests.create('locations',jsonb_build_object('name','Baia 1','code','TRACE-B1','kind','bay','parent_id',tests.id('location'),'active',true),'trace-bay');
select tests.create('locations',jsonb_build_object('name','Carrinho 3','code','TRACE-C3','kind','cart','parent_id',tests.id('trace-bay'),'active',true),'trace-cart');
select tests.create('locations',jsonb_build_object('name','Gaveta 5','code','TRACE-G5','kind','drawer','parent_id',tests.id('trace-cart'),'active',true),'trace-drawer');
do $$declare r jsonb;begin
 r:=tests.tracked('part_register',jsonb_build_object('name','Pitot rastreável','part_number','TRACE-PN','serial_number','TRACE-SN','manufacturer','ALLJET','initial_state','stored','location_id',tests.id('location'),'condition','pending','documentation','pending','work_status','not_informed','linked_aircraft_id',tests.id('aircraft'),'photos',tests.tracking_photos()));
 insert into tests.fixtures values('trace-part',(r->>'id')::uuid);
 perform tests.assert((select count(*)=2 from public.component_photos where part_id=(r->>'id')::uuid),'registration preserves both photo categories');
 perform tests.assert((select bool_and(location_key is not null and mechanic_id is not null) from public.component_photos where part_id=(r->>'id')::uuid),'photo location and authenticated actor captured');
end$$;
create function tests.tracking_data() returns jsonb language sql as $$
 select jsonb_build_object('part_id',id,'version',version,'name','Pitot rastreável','condition','pending','documentation','pending','work_status','not_informed','location_id',location_id,'linked_aircraft_id',linked_aircraft_id,'responsible_mechanic_id',responsible_mechanic_id,'photos','[]'::jsonb) from public.part_instances where id=tests.id('trace-part');
$$;
-- 100 independent operation IDs in one transaction still preserve every version and reason context.
do $$declare n int;before_count int;d jsonb;begin
 select (public.part_revision_list(tests.id('trace-part'))->>'count')::int into before_count;
 for n in 1..100 loop
  d:=tests.tracking_data()||jsonb_build_object('notes','Alteração '||n);
  perform tests.tracked('part_location_update',d);
 end loop;
 perform tests.assert((public.part_revision_list(tests.id('trace-part'))->>'count')::int=before_count+100,'all 100 logical edits remain available');
 perform tests.assert(jsonb_array_length(public.part_revision_list(tests.id('trace-part'),5)->'rows')>0,'history beyond 100 entries remains paginated');
 perform tests.assert((select bool_and(actor_id is not null and actor_name is not null) from public.part_revisions where part_id=tests.id('trace-part')),'every new revision identifies authenticated actor');
 perform tests.assert((select bool_and(before_data is not null) from public.part_revisions where part_id=tests.id('trace-part') and revision>1),'all later revisions retain before snapshot');
 perform tests.assert((select after_data->'profile'->>'notes'='Alteração 1' from public.part_revisions where part_id=tests.id('trace-part') and after_data->'profile'->>'notes'='Alteração 1' limit 1),'first note was not overwritten');
end$$;
-- Movement requires new photos; returning to a previous drawer is a new visit.
do $$declare old_key uuid;d jsonb;count_before int;key2 uuid;begin
 select location_key into old_key from public.part_instances where id=tests.id('trace-part');
 d:=tests.tracking_data()||jsonb_build_object('location_id',tests.id('trace-drawer'));
 select count(*) into count_before from public.part_revisions where part_id=tests.id('trace-part');
 begin perform tests.tracked('part_location_update',d);raise exception 'unexpected';exception when others then if sqlerrm<>'PART_LOCATION_PHOTO_REQUIRED' then raise;end if;end;
 perform tests.assert((select count(*)=count_before from public.part_revisions where part_id=tests.id('trace-part')),'failed movement rolls back history and data');
 perform tests.tracked('part_location_update',d||jsonb_build_object('photos',tests.tracking_photos(),'work_status','in_maintenance'));
 select location_key into key2 from public.part_instances where id=tests.id('trace-part');
 perform tests.assert(key2<>old_key,'new physical visit has unique key');
 perform tests.assert(public.part_location_context(jsonb_build_object('location_id',tests.id('trace-drawer')))->>'label' like '%Baia 1%Carrinho 3%Gaveta 5%','complete hierarchical path is retained');
 perform tests.assert((public.list_components(null,'Gaveta 5','all')->>'count')::int>=1,'global part search matches full location');
 perform tests.assert((public.list_components(null,'TRACE-SN','stock')->>'count')::int=0,'maintenance unit is not available replacement stock');
 perform tests.tracked('part_location_update',tests.tracking_data()||jsonb_build_object('location_id',tests.id('location'),'photos',tests.tracking_photos()));
 perform tests.assert((select location_key<>old_key and location_key<>key2 from public.part_instances where id=tests.id('trace-part')),'return to an old place never reuses old visit photo');
 perform tests.assert((select count(*)=6 from public.component_photos where part_id=tests.id('trace-part')),'all original and movement photos preserved');
end$$;
-- A stale form and a malformed second photo cannot leave partial profile/photos/history.
do $$declare d jsonb;before_count int;before_photos int;begin
 d:=tests.tracking_data();perform tests.tracked('part_location_update',d||jsonb_build_object('notes','Concorrente'));
 begin perform tests.tracked('part_location_update',d||jsonb_build_object('notes','Obsoleto'));raise exception 'unexpected';exception when others then if sqlerrm<>'CONFLICT' then raise;end if;end;
 select count(*) into before_count from public.part_revisions where part_id=tests.id('trace-part');select count(*) into before_photos from public.component_photos where part_id=tests.id('trace-part');
 begin perform tests.tracked('part_location_update',tests.tracking_data()||jsonb_build_object('notes','Deve reverter','photos',jsonb_set(tests.tracking_photos(),'{1,mime_type}','"application/pdf"')));raise exception 'unexpected';exception when others then if sqlerrm not in ('INVALID_OPERATION','COMPONENT_PHOTO_INVALID') then raise;end if;end;
 perform tests.assert((select count(*)=before_count from public.part_revisions where part_id=tests.id('trace-part')),'bad photo rolls back every intermediate revision');
 perform tests.assert((select count(*)=before_photos from public.component_photos where part_id=tests.id('trace-part')),'bad batch never leaves half the photos');
end$$;
select tests.assert(not has_table_privilege('service_role','public.part_revisions','INSERT,UPDATE,DELETE,TRUNCATE'),'server cannot directly rewrite or fabricate historical rows');
select tests.assert(not has_function_privilege('service_role','public.capture_part_revision(uuid,text)','EXECUTE'),'server cannot bypass historical actor boundary');
select tests.assert(not has_table_privilege('anon','public.part_revisions','SELECT'),'anonymous history forbidden');
select tests.assert((select relrowsecurity from pg_class where oid='public.part_revisions'::regclass),'history RLS enabled');
do $$begin
 begin update public.part_revisions set reason='alterado' where part_id=tests.id('trace-part');raise exception 'unexpected';exception when others then if sqlerrm<>'FORBIDDEN' then raise;end if;end;
 begin delete from public.part_revisions where part_id=tests.id('trace-part');raise exception 'unexpected';exception when others then if sqlerrm<>'FORBIDDEN' then raise;end if;end;
end$$;

-- Installed registration/removal uses the existing physical episode rather than bypassing it.
do $$declare r jsonb;trace_id uuid;ep uuid;u public.part_instances;old_key uuid;begin
 r:=tests.tracked('part_register',jsonb_build_object('name','Pitot instalado rastreável','part_number','TRACE-PN','serial_number','TRACE-INSTALLED','manufacturer','ALLJET','initial_state','installed','position','TRACE-POS','installed_at',(now() at time zone 'America/Sao_Paulo')::date,'linked_aircraft_id',tests.id('aircraft'),'condition','serviceable','documentation','complete','work_status','not_informed','photos',tests.tracking_photos()));
 trace_id:=(r->>'id')::uuid;
 select * into u from public.part_instances where part_instances.id=trace_id;
 select ci.id into ep from public.component_installations ci where ci.part_id=trace_id and closed_at is null;
 perform tests.assert(u.logistics='installed' and ep is not null,'installed registration creates its formal episode');
 perform tests.tracked('part_location_update',jsonb_build_object('part_id',trace_id,'version',u.version,'installation_id',ep,'removed_at',(now() at time zone 'America/Sao_Paulo')::date,'name','Pitot removido rastreável','location_id',tests.id('trace-drawer'),'location_detail','Suporte azul','condition','quarantine','documentation','complete','work_status','in_inspection','linked_aircraft_id',tests.id('aircraft'),'photos',tests.tracking_photos()));
 perform tests.assert((select logistics='stored' and documentation='pending' and condition='quarantine' from public.part_instances where part_instances.id=trace_id),'removal never automatically releases technical documentation');
 perform tests.assert((select closed_at is not null from public.component_installations where component_installations.id=ep),'removal closes existing installation');
 perform tests.assert((public.part_tracking_snapshot(trace_id)->'location'->>'label') like '%Gaveta 5%Suporte azul%','custom location detail is searchable and preserved');
 select location_key into old_key from public.part_instances where part_instances.id=trace_id;
 perform tests.call(jsonb_build_object('action','update','entity','locations','id',tests.id('trace-cart'),'version',1,'data',jsonb_build_object('name','Carrinho 4','code','TRACE-C3','kind','cart','parent_id',tests.id('trace-bay'),'active',true),'reason','Renomeação de carrinho TESTE'));
 perform tests.assert((select location_key<>old_key from public.part_instances where part_instances.id=trace_id),'parent rename starts fresh location evidence');
 perform tests.assert(exists(select 1 from public.part_revisions where part_id=trace_id and before_data->'location'->>'label' like '%Carrinho 3%' and after_data->'location'->>'label' like '%Carrinho 4%'),'rename records old and new full paths');
 perform tests.assert((public.list_components(null,'TRACE-INSTALLED','all')->'rows'->0->>'location_photo_version_id') is null,'a photograph of the previous container label is not current evidence');
end$$;

-- The installed-registration exception is scoped to the exact internal unit ID.
do $$begin
 begin
  perform tests.call(jsonb_build_object('action','create','entity','part_instances','data',jsonb_build_object('catalog_id',tests.id('part'),'serial_number','FORGED-NO-LOCATION','logistics','installed','aircraft_id',tests.id('aircraft'),'position','FORGED-POS','condition','serviceable','documentation','complete'),'reason','Tentativa fora do fluxo'));
  raise exception 'unexpected';
 exception when others then if sqlerrm not in ('INVALID_OPERATION','PART_REFERENCE_INVALID','FORBIDDEN') then raise;end if;end;
 perform tests.assert(not exists(select 1 from public.part_instances where serial_number='FORGED-NO-LOCATION'),'no generic command can bypass initial location validation');
end$$;
