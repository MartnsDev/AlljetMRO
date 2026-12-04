-- Isolated fixtures; do not reuse stock race balances.
select tests.create('stock_lots',jsonb_build_object('catalog_id',tests.id('part'),'code','TEST-INVENTORY','location_id',tests.id('location'),'condition','pending','documentation','pending'),'inventory-lot');
select tests.create('physical_counts',jsonb_build_object('name','Inventário TESTE','location_id',tests.id('location')),'inventory');
select tests.create('physical_counts',jsonb_build_object('name','Inventário vazio TESTE','location_id',tests.id('location')),'empty-inventory');
select tests.call(jsonb_build_object('action','stock','data',jsonb_build_object('lot_id',tests.id('inventory-lot'),'kind','receive','quantity',10),'reason','Recebimento inventário TESTE'));
select tests.call(jsonb_build_object('action','stock','data',jsonb_build_object('lot_id',tests.id('inventory-lot'),'kind','verify','quantity',1,'version',2,'condition','serviceable','documentation','complete'),'reason','Liberação inventário TESTE'));
do $$declare r jsonb; reviewed int; n text;begin
 begin perform tests.call(jsonb_build_object('action','inventory_close','data',jsonb_build_object('id',tests.id('empty-inventory')),'reason','Encerramento vazio'));raise exception 'unexpected';exception when others then if sqlerrm<>'INVENTORY_EMPTY' then raise;end if;end;
 select version into reviewed from public.stock_lots where id=tests.id('inventory-lot');
 foreach n in array array['-1','1000000000001','NaN','Infinity','-Infinity'] loop
  begin perform tests.call(jsonb_build_object('action','inventory_count','data',jsonb_build_object('count_id',tests.id('inventory'),'lot_id',tests.id('inventory-lot'),'lot_version',reviewed,'counted',n),'reason','Contagem inválida'));raise exception 'unexpected';exception when others then if sqlerrm<>'INVALID_OPERATION' then raise;end if;end;
 end loop;
 r:=tests.call(jsonb_build_object('action','inventory_count','data',jsonb_build_object('count_id',tests.id('inventory'),'lot_id',tests.id('inventory-lot'),'lot_version',reviewed,'counted',8),'reason','Contagem inicial'));
 insert into tests.fixtures values('inventory-item',(r->>'id')::uuid);
 begin perform tests.call(jsonb_build_object('action','inventory_close','data',jsonb_build_object('id',tests.id('inventory')),'reason','Encerramento pendente'));raise exception 'unexpected';exception when others then if sqlerrm<>'INVENTORY_PENDING' then raise;end if;end;
 perform tests.call(jsonb_build_object('action','stock','data',jsonb_build_object('lot_id',tests.id('inventory-lot'),'kind','discard','quantity',1),'reason','Saída após contagem'));
 perform tests.call(jsonb_build_object('action','stock','data',jsonb_build_object('lot_id',tests.id('inventory-lot'),'kind','receive','quantity',1),'reason','Entrada restaura quantidade'));
 begin perform tests.call(jsonb_build_object('action','inventory_reconcile','data',jsonb_build_object('id',tests.id('inventory-item'),'version',1),'reason','Snapshot antigo ABA'));raise exception 'unexpected';exception when others then if sqlerrm<>'INVENTORY_STOCK_CHANGED' then raise;end if;end;
 perform tests.assert((select quantity=10 from public.stock_lots where id=tests.id('inventory-lot')) and (select not reconciled from public.physical_count_items where id=tests.id('inventory-item')),'same physical balance after movements cannot approve an old count');
 r:=tests.call(jsonb_build_object('action','inventory_recount','data',jsonb_build_object('id',tests.id('inventory-item'),'version',1,'lot_version',(select version from public.stock_lots where id=tests.id('inventory-lot')),'counted',12),'reason','Nova contagem física'));
 begin perform tests.call(jsonb_build_object('action','inventory_reconcile','data',jsonb_build_object('id',tests.id('inventory-item'),'version',1),'reason','Tela anterior à recontagem'));raise exception 'unexpected';exception when others then if sqlerrm<>'INVENTORY_ITEM_CHANGED' then raise;end if;end;
 perform tests.call(jsonb_build_object('action','inventory_reconcile','data',jsonb_build_object('id',tests.id('inventory-item'),'version',(r->>'version')::int),'reason','Conciliação da sobra'));
 perform tests.assert((select quantity=12 and condition='pending' and documentation='pending' from public.stock_lots where id=tests.id('inventory-lot')),'surplus stock remains pending for reassessment');
 perform tests.assert(exists(select 1 from public.audit_events where entity_id=tests.id('inventory-item') and before_data->>'counted'='8' and after_data->>'counted'='12'),'recount preserves previous count in audit');
 begin perform tests.call(jsonb_build_object('action','inventory_close','data',jsonb_build_object('id',tests.id('inventory'),'empty',true),'reason','Encerramento vazio desatualizado'));raise exception 'unexpected';exception when others then if sqlerrm<>'INVENTORY_CHANGED' then raise;end if;end;
 perform tests.call(jsonb_build_object('action','inventory_close','data',jsonb_build_object('id',tests.id('inventory')),'reason','Encerramento conciliado'));
 begin perform tests.call(jsonb_build_object('action','inventory_recount','data',jsonb_build_object('id',tests.id('inventory-item'),'version',3,'lot_version',(select version from public.stock_lots where id=tests.id('inventory-lot')),'counted',11),'reason','Recontagem após encerramento'));raise exception 'unexpected';exception when others then if sqlerrm<>'INVENTORY_CLOSED' then raise;end if;end;
end$$;
-- Fixtures for independent sessions racing on parent/item locks.
select tests.create('physical_counts',jsonb_build_object('name','Corrida encerrar TESTE','location_id',tests.id('location')),'inventory-race-close');
select tests.create('stock_lots',jsonb_build_object('catalog_id',tests.id('part'),'code','TEST-INV-CLOSE-A','location_id',tests.id('location'),'condition','pending','documentation','pending'),'inventory-race-ready-lot');
select tests.create('stock_lots',jsonb_build_object('catalog_id',tests.id('part'),'code','TEST-INV-CLOSE-B','location_id',tests.id('location'),'condition','pending','documentation','pending'),'inventory-race-new-lot');
do $$declare r jsonb;begin
 r:=tests.call(jsonb_build_object('action','inventory_count','data',jsonb_build_object('count_id',tests.id('inventory-race-close'),'lot_id',tests.id('inventory-race-ready-lot'),'lot_version',1,'counted',0),'reason','Contagem sem diferença'));
 perform tests.call(jsonb_build_object('action','inventory_reconcile','data',jsonb_build_object('id',(r->>'id')::uuid,'version',1),'reason','Conferência sem diferença'));
 perform tests.assert((select version=1 from public.stock_lots where id=tests.id('inventory-race-ready-lot')),'matching count does not rewrite lot version');
end$$;
select tests.create('physical_counts',jsonb_build_object('name','Corrida recontar TESTE','location_id',tests.id('location')),'inventory-race-recount');
select tests.create('stock_lots',jsonb_build_object('catalog_id',tests.id('part'),'code','TEST-INV-RECOUNT','location_id',tests.id('location'),'condition','pending','documentation','pending'),'inventory-race-recount-lot');
do $$declare r jsonb;begin
 perform tests.call(jsonb_build_object('action','stock','data',jsonb_build_object('lot_id',tests.id('inventory-race-recount-lot'),'kind','receive','quantity',10),'reason','Recebimento de teste'));
 r:=tests.call(jsonb_build_object('action','inventory_count','data',jsonb_build_object('count_id',tests.id('inventory-race-recount'),'lot_id',tests.id('inventory-race-recount-lot'),'lot_version',2,'counted',8),'reason','Contagem de teste'));
 insert into tests.fixtures values('inventory-race-recount-item',(r->>'id')::uuid);
end$$;
-- Model an older pending item with no historical version; never infer that snapshot.
select tests.create('physical_counts',jsonb_build_object('name','Legado TESTE','location_id',tests.id('location')),'inventory-legacy');
do $$declare r jsonb;begin
 r:=tests.call(jsonb_build_object('action','inventory_count','data',jsonb_build_object('count_id',tests.id('inventory-legacy'),'lot_id',tests.id('inventory-race-ready-lot'),'lot_version',1,'counted',0),'reason','Fixture de contagem antiga'));
 update public.physical_count_items set lot_version=null where id=(r->>'id')::uuid;
 begin perform tests.call(jsonb_build_object('action','inventory_reconcile','data',jsonb_build_object('id',(r->>'id')::uuid,'version',2),'reason','Conciliação legada'));raise exception 'unexpected';exception when others then if sqlerrm<>'INVENTORY_STOCK_CHANGED' then raise;end if;end;
 r:=tests.call(jsonb_build_object('action','inventory_recount','data',jsonb_build_object('id',(r->>'id')::uuid,'version',2,'lot_version',1,'counted',0),'reason','Conferência física atual'));
 perform tests.call(jsonb_build_object('action','inventory_reconcile','data',jsonb_build_object('id',(r->>'id')::uuid,'version',(r->>'version')::int),'reason','Conciliação após recontagem'));
 perform tests.assert(true,'legacy pending count requires an explicit new physical count');
end$$;
-- Explicit empty closure avoids requiring a fabricated zero count.
select tests.create('locations','{"name":"Local vazio inventário TESTE","code":"TEST-INV-EMPTY","kind":"workshop","active":true}','inventory-empty-location');
select tests.create('physical_counts',jsonb_build_object('name','Sessão vazia TESTE','location_id',tests.id('inventory-empty-location')),'inventory-empty-session');
do $$begin
 begin perform tests.call(jsonb_build_object('action','archive','entity','locations','id',tests.id('inventory-empty-location'),'version',1,'reason','Arquivar sessão aberta'));raise exception 'unexpected';exception when others then if sqlerrm<>'UNAVAILABLE' then raise;end if;end;
 perform tests.call(jsonb_build_object('action','inventory_close','data',jsonb_build_object('id',tests.id('inventory-empty-session'),'empty',true),'reason','Encerrar sessão vazia explicitamente'));
 perform tests.assert(not exists(select 1 from public.physical_count_items where count_id=tests.id('inventory-empty-session')),'empty closure never fabricates a physical count');
 perform tests.call(jsonb_build_object('action','archive','entity','locations','id',tests.id('inventory-empty-location'),'version',1,'reason','Local sem sessão aberta'));
end$$;
