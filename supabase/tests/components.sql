-- Local-only, uses the confirmed operation boundary and existing identities.
select tests.create('part_instances',jsonb_build_object('catalog_id',tests.id('part'),'serial_number','COMP-A','location_id',tests.id('location'),'condition','serviceable','documentation','complete'),'component-a');
select tests.create('part_instances',jsonb_build_object('catalog_id',tests.id('part'),'serial_number','COMP-B','location_id',tests.id('location'),'condition','serviceable','documentation','complete'),'component-b');
select tests.create('part_instances',jsonb_build_object('catalog_id',tests.id('part'),'serial_number','COMP-C','location_id',tests.id('location'),'condition','serviceable','documentation','complete'),'component-c');
select tests.create('work_orders',jsonb_build_object('name','OS componentes','aircraft_id',tests.id('aircraft'),'priority','normal'),'component-order');
select tests.create('documents','{"name":"Certificado componente","category":"certificate"}','component-doc');
select tests.call(jsonb_build_object('action','create','entity','document_links','data',jsonb_build_object('entity','part_instances','entity_id',tests.id('component-a'),'document_id',tests.id('component-doc')),'reason','Documento da unidade'));
create function tests.comp(action text,d jsonb) returns jsonb language sql as $$select tests.call(jsonb_build_object('action',action,'data',d,'reason','Rastreabilidade componentes TESTE'))$$;
create function tests.comp_base(n text) returns jsonb language sql as $$select jsonb_build_object('part_id',id,'version',version) from public.part_instances where id=tests.id(n)$$;
create function tests.comp_denied(action text,d jsonb,message text) returns void language plpgsql as $$begin
 begin perform tests.comp(action,d);raise exception 'unexpected';exception when others then if sqlerrm<>message then raise;end if;end;
 perform tests.assert(true,action||' blocks '||message);
end$$;
select tests.comp_denied('component_profile',tests.comp_base('component-a')||'{"profile":{"hours":5}}','INVALID_OPERATION');
select tests.comp('component_profile',tests.comp_base('component-a')||jsonb_build_object('profile',jsonb_build_object('name','Pitot de teste','internal_code','COMP-INT','ata','34','system','Instrumentos','subsystem','Pitot','model','TP','category','Sensor','description','Componente teste','hours',5,'cycles',10,'life_limit','Conforme documento','evidence_document_id',tests.id('component-doc'),'notes','Registro interno')));
select tests.comp_denied('component_install',tests.comp_base('component-a')||jsonb_build_object('aircraft_id',tests.id('aircraft'),'position',' ','installed_at',(now() at time zone 'America/Sao_Paulo')::date),'COMPONENT_POSITION_REQUIRED');
select tests.comp_denied('component_install',tests.comp_base('component-a')||jsonb_build_object('aircraft_id',tests.id('aircraft'),'position',U&'PITOT\200b','installed_at',(now() at time zone 'America/Sao_Paulo')::date),'COMPONENT_POSITION_REQUIRED');
select tests.comp_denied('component_install',tests.comp_base('component-a')||jsonb_build_object('aircraft_id',tests.id('aircraft'),'position','PITOT-L','installed_at',(now() at time zone 'America/Sao_Paulo')::date+1),'INVALID_OPERATION');
select tests.comp_denied('component_install',tests.comp_base('component-a')||jsonb_build_object('aircraft_id',tests.id('aircraft'),'position','PITOT-L','installed_at',(now() at time zone 'America/Sao_Paulo')::date,'work_order_id',tests.id('order')),'COMPONENT_WORK_ORDER');
select tests.comp('component_install',tests.comp_base('component-a')||jsonb_build_object('aircraft_id',tests.id('aircraft'),'position','PITOT-L','installed_at',(now() at time zone 'America/Sao_Paulo')::date,'work_order_id',tests.id('component-order')));
insert into tests.fixtures select 'component-installation',id from public.component_installations where part_id=tests.id('component-a') and closed_at is null;
select tests.comp_denied('component_install',tests.comp_base('component-b')||jsonb_build_object('aircraft_id',tests.id('aircraft'),'position',' pitot-l ','installed_at',(now() at time zone 'America/Sao_Paulo')::date),'COMPONENT_POSITION_OCCUPIED');
select tests.comp_denied('component_install',tests.comp_base('component-a')||jsonb_build_object('aircraft_id',tests.id('aircraft'),'position','OTHER','installed_at',(now() at time zone 'America/Sao_Paulo')::date),'UNAVAILABLE');
-- Existing generic installation cannot bypass position ownership.
select tests.comp_denied('part_move',tests.comp_base('component-b')||jsonb_build_object('aircraft_id',tests.id('aircraft'),'position','pitot-l','kind','install'),'COMPONENT_POSITION_OCCUPIED');
-- Invalid replacement rolls both movements back, including an error in the NEW install trigger.
do $$declare d jsonb;before_count int;begin
 d:=tests.comp_base('component-a')||jsonb_build_object('installation_id',tests.id('component-installation'),'replacement_id',tests.id('component-b'),'replacement_version',1,'removed_at',(now() at time zone 'America/Sao_Paulo')::date,'installed_at',(now() at time zone 'America/Sao_Paulo')::date,'destination_id',tests.id('location'),'condition','quarantine');
 perform tests.comp_denied('component_replace',d||jsonb_build_object('replacement_version',999),'UNAVAILABLE');
 perform tests.comp_denied('component_replace',d||jsonb_build_object('installed_at',(now() at time zone 'America/Sao_Paulo')::date-1),'INVALID_OPERATION');
 perform tests.comp('component_profile',tests.comp_base('component-b')||jsonb_build_object('profile',jsonb_build_object('expires_at',(now() at time zone 'America/Sao_Paulo')::date-1,'evidence_document_id',tests.id('component-doc'))));
 exception when others then if sqlerrm<>'COMPONENT_EVIDENCE' then raise;end if;
end$$;
-- Give B its own dated evidence; expired stock cannot complete the second half of a replacement.
select tests.call(jsonb_build_object('action','create','entity','document_links','data',jsonb_build_object('entity','part_instances','entity_id',tests.id('component-b'),'document_id',tests.id('component-doc')),'reason','Referência documental B'));
select tests.comp('component_profile',tests.comp_base('component-b')||jsonb_build_object('profile',jsonb_build_object('expires_at',(now() at time zone 'America/Sao_Paulo')::date-1,'evidence_document_id',tests.id('component-doc'))));
select tests.comp_denied('component_replace',tests.comp_base('component-a')||jsonb_build_object('installation_id',tests.id('component-installation'),'replacement_id',tests.id('component-b'),'replacement_version',2,'removed_at',(now() at time zone 'America/Sao_Paulo')::date,'installed_at',(now() at time zone 'America/Sao_Paulo')::date,'destination_id',tests.id('location'),'condition','quarantine'),'UNAVAILABLE');
select tests.assert((select logistics='installed' from public.part_instances where id=tests.id('component-a')) and (select closed_at is null from public.component_installations where id=tests.id('component-installation')) and (select logistics='stored' from public.part_instances where id=tests.id('component-b')),'failed second replacement step restores old installation and stock');
select tests.comp('component_profile',tests.comp_base('component-b')||'{"profile":{"name":"Novo Pitot"}}');
-- Photos bind to exact episodes and immutable document versions; upload route supplies only private paths.
do $$declare d jsonb;r jsonb;v uuid;before_ep int;begin
 d:=tests.comp_base('component-a')||jsonb_build_object('installation_id',tests.id('component-installation'),'document_id',gen_random_uuid(),'caption','Plaqueta do Pitot','kind','plate','sha256',repeat('a',64),'mime_type','image/jpeg','size_bytes',100,'object_path','bad');
 perform tests.comp_denied('component_photo',d,'INVALID_OPERATION');
 d:=d||jsonb_build_object('object_path',(d->>'document_id')||'/'||repeat('b',64)||'/'||repeat('x',43));
 r:=tests.comp('component_photo',d);insert into tests.fixtures values('component-photo',(r->>'id')::uuid);
 perform tests.assert((select count(*)=1 from public.component_installations where part_id=tests.id('component-a')),'photo update does not create another physical installation');
 select document_version_id into v from public.component_photos where id=(r->>'id')::uuid;
 perform tests.assert((select scan_status='pending' from public.document_versions where id=v),'new component image is not automatically trusted');
 perform tests.comp('component_photo_edit',tests.comp_base('component-a')||jsonb_build_object('photo_id',r->>'id','photo_version',1,'caption','Plaqueta corrigida'));
 perform tests.assert(exists(select 1 from public.audit_events where entity='component_photos' and entity_id=(r->>'id')::uuid and before_data->>'caption'='Plaqueta do Pitot' and after_data->>'caption'='Plaqueta corrigida'),'caption correction retains original evidence in audit');
end$$;
-- Successful replacement and repeated delivery apply exactly once.
do $$declare d jsonb;op uuid:=gen_random_uuid();r jsonb;begin
 d:=tests.comp_base('component-a')||jsonb_build_object('installation_id',tests.id('component-installation'),'replacement_id',tests.id('component-b'),'replacement_version',3,'removed_at',(now() at time zone 'America/Sao_Paulo')::date,'installed_at',(now() at time zone 'America/Sao_Paulo')::date,'destination_id',tests.id('receiving'),'condition','quarantine','work_order_id',tests.id('component-order'));
 r:=tests.call(jsonb_build_object('action','component_replace','data',d,'reason','Substituição idempotente'),op);
 perform tests.call(jsonb_build_object('action','component_replace','data',d,'reason','Substituição idempotente'),op);
 perform tests.assert((select logistics='stored' and condition='quarantine' and documentation='pending' and aircraft_id is null and location_id=tests.id('receiving') from public.part_instances where id=tests.id('component-a')),'removed unit is quarantined, not free or automatically approved stock');
 perform tests.assert((select logistics='installed' and aircraft_id=tests.id('aircraft') and position='PITOT-L' from public.part_instances where id=tests.id('component-b')),'replacement unit occupies the old aircraft position');
 perform tests.assert((select count(*)=2 from public.component_installations where aircraft_id=tests.id('aircraft') and position_key='pitot-l'),'position retains both episodes after replacement retry');
 perform tests.assert((select installation_snapshot->'profile'->>'internal_code'='COMP-INT' and closed_at is not null and main_photo_id=tests.id('component-photo') from public.component_installations where id=tests.id('component-installation')),'original installation metadata and principal image remain intact');
 begin update public.component_photos set installation_id=null where id=tests.id('component-photo');raise exception 'unexpected';exception when others then if sqlerrm<>'FORBIDDEN' then raise;end if;end;
 begin update public.component_installations set installation_snapshot='{}'::jsonb where id=tests.id('component-installation');raise exception 'unexpected';exception when others then if sqlerrm<>'FORBIDDEN' then raise;end if;end;
 perform tests.assert((select installation_id=tests.id('component-installation') from public.component_photos where id=tests.id('component-photo')),'previous photo is never reassigned to replacement');
 perform tests.assert((public.list_components(tests.id('aircraft'),'COMP-INT','removed')->>'count')::int=1,'removed component searchable by internal code in aircraft history');
 perform tests.assert((public.list_components(null,'COMP-B','stock')->>'count')::int=0,'installed serialized unit never returned as available stock');
 perform tests.assert((public.list_components(tests.id('aircraft'),'34','removed')->>'count')::int=1,'search uses ATA metadata');
end$$;
select tests.assert(not has_function_privilege('service_role','public.component_operation(text,jsonb)','EXECUTE'),'component handler cannot bypass the confirmation boundary');
-- Fixtures for simultaneous installs into one position (one must fail).
select tests.create('part_instances',jsonb_build_object('catalog_id',tests.id('part'),'serial_number','COMP-RACE','location_id',tests.id('location'),'condition','serviceable','documentation','complete'),'component-race');

-- Archived catalogs remain visible in history, but their units are not offered as stock.
select tests.create('part_catalog','{"name":"COMP-ARCHIVED","part_number":"COMP-ARCHIVED","unit":"un","minimum_stock":0}','component-archived-catalog');
select tests.create('part_instances',jsonb_build_object('catalog_id',tests.id('component-archived-catalog'),'serial_number','COMP-ARCHIVED-SN','location_id',tests.id('location'),'condition','serviceable','documentation','complete'),'component-archived-unit');
select tests.call(jsonb_build_object('action','archive','entity','part_catalog','id',tests.id('component-archived-catalog'),'version',1,'reason','Arquivamento de catálogo TESTE'));
select tests.assert((public.list_components(null,'COMP-ARCHIVED-SN','stock')->>'count')::int=0,'archived catalog cannot appear as available serialized stock');
select tests.comp_denied('component_install',tests.comp_base('component-archived-unit')||jsonb_build_object('aircraft_id',tests.id('aircraft'),'position','ARCHIVED-COMP','installed_at',(now() at time zone 'America/Sao_Paulo')::date),'UNAVAILABLE');
