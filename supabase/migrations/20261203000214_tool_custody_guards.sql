-- Changes only individual checkout, return and condition branches. Compatible with the
-- operation function from 008 and the hardened wrapper/legacy pair from 009.
-- Fail closed on an unknown function layout; preserve all other actions/grants.
do $migration$
declare target regprocedure; body text; start_at int; end_at int;
begin
 target:=to_regprocedure('public.run_operation_legacy(uuid,uuid,uuid,text,jsonb)');
 if target is null then target:=to_regprocedure('public.run_operation(uuid,uuid,uuid,text,jsonb)');end if;
 if target is null then raise exception 'Operation function not found';end if;
 select pg_get_functiondef(target) into body;
 start_at:=strpos(body,' elsif action=''tool_checkout'' then');
 end_at:=strpos(body,' elsif action=''tool_condition'' then');
 if start_at=0 or end_at<=start_at then raise exception 'Unknown tool operation layout; review migration';end if;
 body:=substring(body from 1 for start_at-1)||$branches$
 elsif action='tool_checkout' then
 select * into tool from public.tools where id=(data->>'tool_id')::uuid and archived_at is null for update;
 if not found then raise exception 'NOT_FOUND';end if;
 if tool.status<>'available' or (tool.calibration_required and (tool.calibration_due is null or tool.calibration_due<(now() at time zone 'America/Sao_Paulo')::date)) or exists(select 1 from public.tool_discrepancies where tool_id=tool.id and status<>'resolved') or exists(select 1 from public.tool_kit_items where tool_id=tool.id) or exists(select 1 from public.tool_checkouts where tool_id=tool.id and returned_at is null) then raise exception 'UNAVAILABLE';end if;
 if tool.calibration_required and not coalesce((select c.result='accepted' and c.due_at>=(now() at time zone 'America/Sao_Paulo')::date from public.tool_calibrations c where c.tool_id=tool.id order by c.created_at desc,c.id desc limit 1),false) then raise exception 'UNAVAILABLE';end if;
 if length(btrim(coalesce(data->>'destination',''))) not between 2 and 200 then raise exception 'INVALID_OPERATION';end if;
 if data->>'due_at' is not null and (data->>'due_at')::timestamptz<=now() then raise exception 'TOOL_DUE_IN_PAST';end if;
 perform 1 from public.locations where id=tool.location_id and active and archived_at is null for share;
 if not found then raise exception 'TOOL_LOCATION_INVALID';end if;
 if data->>'aircraft_id' is not null then
 perform 1 from public.aircraft where id=(data->>'aircraft_id')::uuid and archived_at is null for share;
 if not found then raise exception 'INVALID_OPERATION';end if;end if;
 if data->>'task_id' is not null then
 perform 1 from public.maintenance_tasks where id=(data->>'task_id')::uuid and archived_at is null for share;
 if not found then raise exception 'INVALID_OPERATION';end if;end if;
 if data->>'work_order_id' is not null then
 perform 1 from public.work_orders where id=(data->>'work_order_id')::uuid and archived_at is null for share;
 if not found then raise exception 'INVALID_OPERATION';end if;end if;
 update public.tools set status='in_use' where id=tool.id;
 insert into public.tool_checkouts(tool_id,mechanic_id,destination,aircraft_id,task_id,work_order_id,due_at) values(tool.id,actor,btrim(data->>'destination'),(data->>'aircraft_id')::uuid,(data->>'task_id')::uuid,(data->>'work_order_id')::uuid,(data->>'due_at')::timestamptz) returning to_jsonb(tool_checkouts.*) into result;
 elsif action='tool_return' then
 select * into tool from public.tools where id=(data->>'tool_id')::uuid for update;
 if not found then raise exception 'NOT_FOUND';end if;
 -- The operator must return the exact loan reviewed, never a later loan.
 if data->>'checkout_id' is null then raise exception 'TOOL_CHECKOUT_CHANGED';end if;
 select * into checkout from public.tool_checkouts where id=(data->>'checkout_id')::uuid and tool_id=tool.id and returned_at is null for update;
 if not found then raise exception 'TOOL_CHECKOUT_CHANGED';end if;
 state:=data->>'condition';dest:=(data->>'location_id')::uuid;
 if state is null or state not in ('available','damaged','quarantine','missing') or dest is null then raise exception 'INVALID_OPERATION';end if;
 perform 1 from public.locations where id=dest and active and archived_at is null for share;
 if not found then raise exception 'TOOL_LOCATION_INVALID';end if;
 -- Receiving custody does not release a tool for use, including legacy clients.
 if state='available' then state:='quarantine';end if;
 update public.tool_checkouts set returned_at=now(),return_condition=state,return_location_id=dest where id=checkout.id;
 update public.tools set status=state,location_id=dest where id=tool.id;
 if state in ('damaged','missing') then insert into public.tool_discrepancies(tool_id,name,aircraft_id,task_id,notes) values(tool.id,'Divergência na devolução',checkout.aircraft_id,checkout.task_id,reason);end if;
 result:=jsonb_build_object('id',checkout.id);
$branches$||substring(body from end_at);
 -- Keep condition changes consistent with the same custody/calibration guards.
 start_at:=strpos(body,' elsif action=''tool_condition'' then');
 end_at:=strpos(body,' elsif action=''calibration'' then');
 if start_at=0 or end_at<=start_at then raise exception 'Unknown condition operation layout; review migration';end if;
 body:=substring(body from 1 for start_at-1)||$condition$
 elsif action='tool_condition' then
 state:=data->>'status';if state is null or state not in ('available','damaged','maintenance','quarantine','missing','retired','calibration') then raise exception 'INVALID_OPERATION';end if;
 select * into tool from public.tools where id=(data->>'tool_id')::uuid and archived_at is null for update;
 if not found or tool.status='in_use' or exists(select 1 from public.tool_checkouts where tool_id=tool.id and returned_at is null) then raise exception 'UNAVAILABLE';end if;
 if state='available' then
 if exists(select 1 from public.tool_discrepancies where tool_id=tool.id and status<>'resolved') or (tool.calibration_required and (tool.calibration_due is null or tool.calibration_due<(now() at time zone 'America/Sao_Paulo')::date or not coalesce((select c.result='accepted' and c.due_at>=(now() at time zone 'America/Sao_Paulo')::date from public.tool_calibrations c where c.tool_id=tool.id order by c.created_at desc,c.id desc limit 1),false))) then raise exception 'UNAVAILABLE';end if;
 perform 1 from public.locations where id=tool.location_id and active and archived_at is null for share;
 if not found then raise exception 'TOOL_LOCATION_INVALID';end if;
 end if;
 update public.tools set status=state where id=tool.id;
 if state='missing' then insert into public.tool_discrepancies(tool_id,name,notes) values(tool.id,'Ferramenta não localizada',reason);end if;
 result:=jsonb_build_object('id',tool.id);
$condition$||substring(body from end_at);
 execute body;
end $migration$;
notify pgrst,'reload schema';
