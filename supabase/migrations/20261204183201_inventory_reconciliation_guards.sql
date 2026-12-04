-- Apply schema and operation guards atomically. Legacy snapshots deliberately remain unknown.
begin;
alter table public.physical_count_items add column lot_version integer check(lot_version>0);
create trigger inventory_active_location before insert or update of location_id on public.physical_counts
 for each row execute function public.require_active_location('location_id');
do $migration$
declare target regprocedure; body text; start_at int; end_at int;
begin
 target:=to_regprocedure('public.run_operation_legacy(uuid,uuid,uuid,text,jsonb)');
 if target is null then target:=to_regprocedure('public.run_operation(uuid,uuid,uuid,text,jsonb)');end if;
 if target is null then raise exception 'Operation function not found';end if;
 select pg_get_functiondef(target) into body;
 start_at:=strpos(body,' elsif action=''inventory_count'' then');
 end_at:=strpos(body,' elsif action=''alert_status'' then');
 if start_at=0 or end_at<=start_at then raise exception 'Unknown inventory operation layout; review migration';end if;
 body:=substring(body from 1 for start_at-1)||$inventory$
 elsif action='inventory_count' then
  select to_jsonb(c) into old_row from public.physical_counts c where c.id=(data->>'count_id')::uuid and c.archived_at is null for update;
  if old_row is null then raise exception 'NOT_FOUND';end if;
  if old_row->>'status'<>'open' then raise exception 'INVENTORY_CLOSED';end if;
  select * into lot from public.stock_lots where id=(data->>'lot_id')::uuid and archived_at is null for update;
  if not found then raise exception 'NOT_FOUND';end if;
  if lot.location_id::text is distinct from old_row->>'location_id' then raise exception 'INVENTORY_LOCATION_INVALID';end if;
  perform 1 from public.locations where id=lot.location_id and active and archived_at is null for share;
  if not found then raise exception 'INVENTORY_LOCATION_INVALID';end if;
  if data->>'lot_version' is null or (data->>'lot_version')::int<>lot.version then raise exception 'INVENTORY_STOCK_CHANGED';end if;
  amount:=(data->>'counted')::numeric;
  if amount is null or not (amount>=0 and amount<=1000000000000) or lot.quantity in ('NaN'::numeric,'Infinity'::numeric,'-Infinity'::numeric) then raise exception 'INVALID_OPERATION';end if;
  if exists(select 1 from public.physical_count_items where count_id=(old_row->>'id')::uuid and lot_id=lot.id) then raise exception 'INVENTORY_ALREADY_COUNTED';end if;
  insert into public.physical_count_items(count_id,lot_id,expected,counted,lot_version)
  values((old_row->>'id')::uuid,lot.id,lot.quantity,amount,lot.version) returning to_jsonb(physical_count_items.*) into result;
 elsif action in ('inventory_recount','inventory_reconcile') then
  select * into count_item from public.physical_count_items where id=(data->>'id')::uuid and archived_at is null;
  if not found then raise exception 'NOT_FOUND';end if;
  -- All inventory paths lock session, lot, then item. Closing locks the same session first.
  select to_jsonb(c) into old_row from public.physical_counts c where c.id=count_item.count_id and c.archived_at is null for update;
  if old_row is null then raise exception 'NOT_FOUND';end if;
  if old_row->>'status'<>'open' then raise exception 'INVENTORY_CLOSED';end if;
  select * into lot from public.stock_lots where id=count_item.lot_id and archived_at is null for update;
  if not found then raise exception 'NOT_FOUND';end if;
  select * into count_item from public.physical_count_items where id=(data->>'id')::uuid and archived_at is null for update;
  if not found then raise exception 'NOT_FOUND';end if;
  if count_item.count_id::text is distinct from old_row->>'id' or count_item.lot_id<>lot.id or lot.location_id::text is distinct from old_row->>'location_id' then raise exception 'INVENTORY_LOCATION_INVALID';end if;
  perform 1 from public.locations where id=lot.location_id and active and archived_at is null for share;
  if not found then raise exception 'INVENTORY_LOCATION_INVALID';end if;
  if count_item.reconciled then raise exception 'INVENTORY_ITEM_CLOSED';end if;
  if data->>'version' is null or count_item.version<>(data->>'version')::int then raise exception 'INVENTORY_ITEM_CHANGED';end if;
  if lot.quantity in ('NaN'::numeric,'Infinity'::numeric,'-Infinity'::numeric) or lot.reserved in ('NaN'::numeric,'Infinity'::numeric,'-Infinity'::numeric) then raise exception 'INVALID_OPERATION';end if;
  if action='inventory_recount' then
   if data->>'lot_version' is null or (data->>'lot_version')::int<>lot.version then raise exception 'INVENTORY_STOCK_CHANGED';end if;
   amount:=(data->>'counted')::numeric;
   if amount is null or not (amount>=0 and amount<=1000000000000) then raise exception 'INVALID_OPERATION';end if;
   -- Audit trigger retains the previous expected/count values; no row or history is deleted.
   update public.physical_count_items set expected=lot.quantity,counted=amount,lot_version=lot.version
   where id=count_item.id returning to_jsonb(physical_count_items.*) into result;
  else
   if count_item.lot_version is null or count_item.lot_version<>lot.version or count_item.expected<>lot.quantity then raise exception 'INVENTORY_STOCK_CHANGED';end if;
   if count_item.counted is null or not (count_item.counted>=0 and count_item.counted<=1000000000000) then raise exception 'INVALID_OPERATION';end if;
   if count_item.counted<lot.reserved then raise exception 'INVENTORY_RESERVED';end if;
   amount:=count_item.counted-count_item.expected;
   if amount<>0 then
    update public.stock_lots set quantity=count_item.counted,
      condition=case when amount>0 then 'pending' else condition end,
      documentation=case when amount>0 then 'pending' else documentation end where id=lot.id;
   end if;
   insert into public.stock_movements(lot_id,kind,quantity,reason,operation_id) values(lot.id,'count_adjustment',amount,reason,p_operation);
   update public.physical_count_items set reconciled=true where id=count_item.id returning to_jsonb(physical_count_items.*) into result;
  end if;
$inventory$||substring(body from end_at);
 start_at:=strpos(body,' elsif action=''inventory_close'' then');
 end_at:=strpos(body,' elsif action in (''kit_checkout'',''kit_return'') then');
 if start_at=0 or end_at<=start_at then raise exception 'Unknown inventory closing layout; review migration';end if;
 body:=substring(body from 1 for start_at-1)||$close$
 elsif action='inventory_close' then
  row_id:=(data->>'id')::uuid;
  select to_jsonb(c) into old_row from public.physical_counts c where c.id=row_id and c.archived_at is null for update;
  if old_row is null then raise exception 'NOT_FOUND';end if;
  if old_row->>'status'<>'open' then raise exception 'INVENTORY_CLOSED';end if;
  if coalesce((data->>'empty')::boolean,false) then
   if exists(select 1 from public.physical_count_items where count_id=row_id and archived_at is null) then raise exception 'INVENTORY_CHANGED';end if;
  elsif not exists(select 1 from public.physical_count_items where count_id=row_id and archived_at is null) then raise exception 'INVENTORY_EMPTY';end if;
  if exists(select 1 from public.physical_count_items where count_id=row_id and not reconciled and archived_at is null) then raise exception 'INVENTORY_PENDING';end if;
  update public.physical_counts set status='closed' where id=row_id returning to_jsonb(physical_counts.*) into result;
$close$||substring(body from end_at);
 execute body;
 -- An open count session occupies its location, including locations with zero stock.
 target:=to_regprocedure('public.protect_occupied_location()');
 if target is null then raise exception 'Location protection function not found';end if;
 select pg_get_functiondef(target) into body;
 if strpos(body,'if exists(select 1 from public.stock_lots')=0 then raise exception 'Unknown location guard layout; review migration';end if;
 body:=replace(body,'if exists(select 1 from public.stock_lots','if exists(select 1 from public.physical_counts where location_id=OLD.id and status=''open'' and archived_at is null) or exists(select 1 from public.stock_lots');
 execute body;
end $migration$;
notify pgrst,'reload schema';
commit;
