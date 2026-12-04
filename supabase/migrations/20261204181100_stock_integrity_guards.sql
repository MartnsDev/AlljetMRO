-- Replace only the stock branch; retain session, confirmation, audit, idempotency and grants.
-- Compatible with the direct operation function and the hardened wrapper/legacy pair.
do $migration$
declare target regprocedure; body text; start_at int; end_at int;
begin
 target:=to_regprocedure('public.run_operation_legacy(uuid,uuid,uuid,text,jsonb)');
 if target is null then target:=to_regprocedure('public.run_operation(uuid,uuid,uuid,text,jsonb)');end if;
 if target is null then raise exception 'Operation function not found';end if;
 select pg_get_functiondef(target) into body;
 start_at:=strpos(body,' elsif action=''stock'' then');
 end_at:=strpos(body,' elsif action=''tool_checkout'' then');
 if start_at=0 or end_at<=start_at then raise exception 'Unknown stock operation layout; review migration';end if;
 body:=substring(body from 1 for start_at-1)||$stock$
 elsif action='stock' then
 state:=data->>'kind'; amount:=(data->>'quantity')::numeric;
 if amount is null or not (amount>0 and amount<=1000000000000) or length(btrim(coalesce(reason,'')))<3 then raise exception 'INVALID_OPERATION';end if;
 if state not in ('receive','reserve','release','consume_reserved','consume','discard','transfer','verify') or state is null then raise exception 'INVALID_OPERATION';end if;
 if (state='transfer' and data->>'destination_id' is null)
 or (state<>'transfer' and data->>'destination_id' is not null)
 or (state in ('release','consume_reserved') and data->>'reservation_id' is null)
 or (state not in ('release','consume_reserved') and data->>'reservation_id' is not null)
 or (state<>'verify' and (data->>'condition' is not null or data->>'documentation' is not null)) then raise exception 'INVALID_OPERATION';end if;
 if state='transfer' then
  -- Serialize transfers for the same catalog/lot before locking either endpoint.
  select * into lot from public.stock_lots where id=(data->>'lot_id')::uuid and archived_at is null;
  if not found then raise exception 'NOT_FOUND';end if;
  perform pg_advisory_xact_lock(hashtextextended('stock-transfer:'||jsonb_build_array(lot.catalog_id,lot.code)::text,0));
  dest:=(data->>'destination_id')::uuid;
  perform 1 from public.stock_lots l where l.id=lot.id or (l.catalog_id=lot.catalog_id and l.code=lot.code and l.location_id=dest) order by l.id for update;
 end if;
 select * into lot from public.stock_lots where id=(data->>'lot_id')::uuid and archived_at is null for update;
 if not found then raise exception 'NOT_FOUND';end if;
 if lot.quantity in ('NaN'::numeric,'Infinity'::numeric,'-Infinity'::numeric) or lot.reserved in ('NaN'::numeric,'Infinity'::numeric,'-Infinity'::numeric) then raise exception 'STOCK_BALANCE_INVALID';end if;
 if state='verify' and ((data->>'version') is null or lot.version<>(data->>'version')::int) then raise exception 'STOCK_CHANGED';end if;
 -- Release remains possible even when material is blocked or its location is unavailable.
 if state<>'release' then
  perform 1 from public.locations where id=lot.location_id and active and archived_at is null for share;
  if not found then raise exception 'STOCK_REFERENCE_INVALID';end if;
 end if;
 if state not in ('release','discard') then
  perform 1 from public.part_catalog where id=lot.catalog_id and archived_at is null for share;
  if not found then raise exception 'STOCK_REFERENCE_INVALID';end if;
 end if;
 if data->>'task_id' is not null then
  perform 1 from public.maintenance_tasks where id=(data->>'task_id')::uuid and archived_at is null for share;
  if not found then raise exception 'STOCK_REFERENCE_INVALID';end if;
 end if;
 if data->>'work_order_id' is not null then
  perform 1 from public.work_orders where id=(data->>'work_order_id')::uuid and archived_at is null for share;
  if not found then raise exception 'STOCK_REFERENCE_INVALID';end if;
 end if;
 if data->>'aircraft_id' is not null then
  perform 1 from public.aircraft where id=(data->>'aircraft_id')::uuid and archived_at is null for share;
  if not found then raise exception 'STOCK_REFERENCE_INVALID';end if;
 end if;
 if state in ('consume','reserve','transfer','consume_reserved') and (lot.condition<>'serviceable' or lot.documentation<>'complete' or lot.expires_at<(now() at time zone 'America/Sao_Paulo')::date) then raise exception 'UNAVAILABLE';end if;
 if state='receive' then
  update public.stock_lots set quantity=quantity+amount,condition='pending',documentation='pending' where id=lot.id;
 elsif state='reserve' then
  if lot.quantity-lot.reserved<amount then raise exception 'INSUFFICIENT_STOCK';end if;
  update public.stock_lots set reserved=reserved+amount where id=lot.id;
  insert into public.stock_reservations(lot_id,quantity,purpose) values(lot.id,amount,reason) returning id into row_id;
 elsif state in ('release','consume_reserved') then
  select * into reservation from public.stock_reservations where id=(data->>'reservation_id')::uuid and lot_id=lot.id and status='active' and archived_at is null for update;
  if not found or reservation.quantity<>amount then raise exception 'STOCK_RESERVATION_CHANGED';end if;
  update public.stock_reservations set status=case when state='release' then 'released' else 'consumed' end where id=reservation.id;
  update public.stock_lots set reserved=reserved-amount,quantity=quantity-case when state='release' then 0 else amount end where id=lot.id;
 elsif state in ('consume','discard','transfer') then
  if lot.quantity-lot.reserved<amount then raise exception 'INSUFFICIENT_STOCK';end if;
  if state='transfer' then
   if dest=lot.location_id then raise exception 'INVALID_OPERATION';end if;
   perform 1 from public.locations where id=dest and active and archived_at is null for share;
   if not found then raise exception 'STOCK_REFERENCE_INVALID';end if;
   -- Never merge distinct provenance, opening dates, costs or archived destination rows.
   insert into public.stock_lots(catalog_id,code,location_id,owner_id,supplier_id,quantity,expires_at,opened_at,condition,documentation,unit_cost)
   values(lot.catalog_id,lot.code,dest,lot.owner_id,lot.supplier_id,amount,lot.expires_at,lot.opened_at,lot.condition,lot.documentation,lot.unit_cost)
   on conflict(catalog_id,code,location_id) do update set quantity=public.stock_lots.quantity+excluded.quantity
   where public.stock_lots.archived_at is null
    and public.stock_lots.condition=excluded.condition and public.stock_lots.documentation=excluded.documentation
    and public.stock_lots.owner_id is not distinct from excluded.owner_id
    and public.stock_lots.supplier_id is not distinct from excluded.supplier_id
    and public.stock_lots.expires_at is not distinct from excluded.expires_at
    and public.stock_lots.opened_at is not distinct from excluded.opened_at
    and public.stock_lots.unit_cost is not distinct from excluded.unit_cost
    and public.stock_lots.quantity not in ('NaN'::numeric,'Infinity'::numeric,'-Infinity'::numeric)
   returning id into row_id;
   if not found then raise exception 'STOCK_DESTINATION_CONFLICT';end if;
   -- Both endpoint histories share the same operation and declared actor.
   insert into public.stock_movements(lot_id,kind,quantity,destination_id,reason,operation_id,task_id,work_order_id,aircraft_id)
   values(row_id,'transfer_in',amount,dest,reason,p_operation,(data->>'task_id')::uuid,(data->>'work_order_id')::uuid,(data->>'aircraft_id')::uuid);
  end if;
  update public.stock_lots set quantity=quantity-amount where id=lot.id;
 elsif state='verify' then
  if data->>'condition' is null or data->>'documentation' is null then raise exception 'INVALID_OPERATION';end if;
  update public.stock_lots set condition=data->>'condition',documentation=data->>'documentation' where id=lot.id;amount:=0;
 end if;
 insert into public.stock_movements(lot_id,kind,quantity,destination_id,reason,operation_id,reservation_id,task_id,work_order_id,aircraft_id)
 values(lot.id,state,amount,dest,reason,p_operation,case when state='reserve' then row_id when state in ('release','consume_reserved') then reservation.id else null end,(data->>'task_id')::uuid,(data->>'work_order_id')::uuid,(data->>'aircraft_id')::uuid) returning to_jsonb(stock_movements.*) into result;
 if state='transfer' then result:=result||jsonb_build_object('destination_lot_id',row_id);end if;
$stock$||substring(body from end_at);
 execute body;
end $migration$;
notify pgrst,'reload schema';
