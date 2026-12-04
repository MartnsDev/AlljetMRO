-- Temporary database only. Keep domain fixtures unchanged for the existing race suite.
select tests.create('stock_lots',jsonb_build_object('catalog_id',tests.id('part'),'code','TEST-STOCK-GUARDS','location_id',tests.id('location'),'condition','pending','documentation','pending'),'guard-lot');
select tests.create('stock_lots',jsonb_build_object('catalog_id',tests.id('part'),'code','TEST-STOCK-GUARDS','location_id',tests.id('receiving'),'supplier_id',tests.id('third_party'),'condition','serviceable','documentation','complete'),'guard-destination');
select tests.call(jsonb_build_object('action','stock','data',jsonb_build_object('lot_id',tests.id('guard-lot'),'kind','receive','quantity',10),'reason','Recebimento isolado'));
select tests.call(jsonb_build_object('action','stock','data',jsonb_build_object('lot_id',tests.id('guard-lot'),'kind','verify','quantity',1,'version',2,'condition','serviceable','documentation','complete'),'reason','Conferência isolada'));
do $$declare n text;before_version int;before_events bigint;begin
 foreach n in array array['0','-1','1000000000001','NaN','Infinity','-Infinity'] loop
  begin perform tests.call(jsonb_build_object('action','stock','data',jsonb_build_object('lot_id',tests.id('guard-lot'),'kind','receive','quantity',n),'reason','Quantidade inválida'));raise exception 'unexpected';exception when others then if sqlerrm<>'INVALID_OPERATION' then raise;end if;end;
 end loop;
 select version into before_version from public.stock_lots where id=tests.id('guard-lot');
 select count(*) into before_events from public.audit_events;
 begin perform tests.call(jsonb_build_object('action','stock','data',jsonb_build_object('lot_id',tests.id('guard-lot'),'kind','transfer','quantity',2,'destination_id',tests.id('receiving')),'reason','Fornecedor incompatível'));raise exception 'unexpected';exception when others then if sqlerrm<>'STOCK_DESTINATION_CONFLICT' then raise;end if;end;
 perform tests.assert((select quantity=10 and version=before_version from public.stock_lots where id=tests.id('guard-lot')) and (select count(*)=before_events from public.audit_events),'incompatible transfer rolls back balances, version and audit');
 perform tests.call(jsonb_build_object('action','stock','data',jsonb_build_object('lot_id',tests.id('guard-lot'),'kind','verify','quantity',1,'version',before_version,'condition','serviceable','documentation','complete'),'reason','Contexto de auditoria'));
 -- Simulate legacy metadata locally, under the fixture's declared transaction context.
 update public.stock_lots set supplier_id=null,opened_at=current_date where id=tests.id('guard-destination');
 begin perform tests.call(jsonb_build_object('action','stock','data',jsonb_build_object('lot_id',tests.id('guard-lot'),'kind','transfer','quantity',2,'destination_id',tests.id('receiving')),'reason','Abertura incompatível'));raise exception 'unexpected';exception when others then if sqlerrm<>'STOCK_DESTINATION_CONFLICT' then raise;end if;end;
 update public.stock_lots set opened_at=null,unit_cost=1 where id=tests.id('guard-destination');
 begin perform tests.call(jsonb_build_object('action','stock','data',jsonb_build_object('lot_id',tests.id('guard-lot'),'kind','transfer','quantity',2,'destination_id',tests.id('receiving')),'reason','Custo incompatível'));raise exception 'unexpected';exception when others then if sqlerrm<>'STOCK_DESTINATION_CONFLICT' then raise;end if;end;
 update public.stock_lots set unit_cost=null where id=tests.id('guard-destination');
end$$;
select tests.call(jsonb_build_object('action','stock','data',jsonb_build_object('lot_id',tests.id('guard-lot'),'kind','transfer','quantity',2,'destination_id',tests.id('receiving')),'reason','Transferência compatível'));
select tests.assert((select quantity=8 from public.stock_lots where id=tests.id('guard-lot')) and (select quantity=2 from public.stock_lots where id=tests.id('guard-destination')),'transfer conserves total stock');
select tests.assert(exists(select 1 from public.stock_movements where lot_id=tests.id('guard-destination') and kind='transfer_in' and quantity=2 and destination_id=tests.id('receiving') and reservation_id is null),'destination has its own receipt history');
do $$declare reviewed int;begin
 select version into reviewed from public.stock_lots where id=tests.id('guard-lot');
 perform tests.call(jsonb_build_object('action','stock','data',jsonb_build_object('lot_id',tests.id('guard-lot'),'kind','receive','quantity',1),'reason','Recebimento posterior'));
 begin perform tests.call(jsonb_build_object('action','stock','data',jsonb_build_object('lot_id',tests.id('guard-lot'),'kind','verify','quantity',1,'version',reviewed,'condition','serviceable','documentation','complete'),'reason','Conferência desatualizada'));raise exception 'unexpected';exception when others then if sqlerrm<>'STOCK_CHANGED' then raise;end if;end;
 perform tests.assert((select condition='pending' and documentation='pending' from public.stock_lots where id=tests.id('guard-lot')),'stale verification cannot approve a new receipt');
end$$;
