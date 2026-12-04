-- Isolated test database only, after domain.sql.
do $$begin
 begin perform tests.create('part_catalog','{"name":"duplicate","part_number":" test-pn ","unit":"un","minimum_stock":0}','duplicate-pn');raise exception 'unexpected';exception when others then if sqlerrm<>'PART_IDENTIFIER_CONFLICT' then raise;end if;end;
 perform tests.assert(true,'normalized P/N with missing manufacturer cannot duplicate');
end$$;
select tests.create('part_catalog','{"name":"Different manufacturer","part_number":"TEST-PN","manufacturer":"OTHER","unit":"un","minimum_stock":0}','other-maker');
select tests.create('part_instances',jsonb_build_object('catalog_id',tests.id('other-maker'),'serial_number','TEST-SN','location_id',tests.id('location'),'condition','pending','documentation','pending'),'other-instance');
select tests.assert(jsonb_array_length(public.find_part_identity(' test-pn ',' test-sn ',null)->'units')=2,'ambiguous manufacturers return both actual units');
do $$begin
 begin perform tests.create('part_instances',jsonb_build_object('catalog_id',tests.id('part'),'serial_number',' test-sn ','location_id',tests.id('location'),'condition','pending','documentation','pending'),'duplicate-sn');raise exception 'unexpected';exception when others then if sqlerrm<>'PART_IDENTIFIER_CONFLICT' then raise;end if;end;
 begin update public.part_catalog set part_number='OTHER-PN' where id=tests.id('part');raise exception 'unexpected';exception when others then if sqlerrm<>'PART_IDENTITY_IMMUTABLE' then raise;end if;end;
 perform tests.assert((select part_number='TEST-PN' from public.part_catalog where id=tests.id('part')),'failed identity edit preserves original P/N');
end$$;
select tests.create('documents','{"name":"Test document","category":"internal"}','part-doc');
select tests.create('document_links',jsonb_build_object('document_id',tests.id('part-doc'),'entity','part_instances','entity_id',tests.id('instance')),'part-doc-link');
do $$begin
 begin perform tests.create('document_links',jsonb_build_object('document_id',tests.id('part-doc'),'entity','part_instances','entity_id',tests.id('instance')),'duplicate-link');raise exception 'unexpected';exception when others then if sqlerrm<>'DOCUMENT_LINK_EXISTS' then raise;end if;end;
 perform tests.assert(true,'duplicate active document link rejected');
end$$;
select tests.assert(not has_function_privilege('anon','public.find_part_identity(text,text,uuid)','EXECUTE') and not has_function_privilege('authenticated','public.find_part_identity(text,text,uuid)','EXECUTE'),'identity lookup restricted to backend');
