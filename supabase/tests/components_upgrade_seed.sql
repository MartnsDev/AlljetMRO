-- Executed only by the disposable SQL runner, immediately BEFORE the additive migration.
create schema component_upgrade_test;
create table component_upgrade_test.units(id uuid,version int,created_at timestamptz,aircraft_id uuid,position text);
do $$declare loc uuid;cat uuid;aircraft uuid;u uuid;actor uuid;begin
 select id into actor from public.mechanics where name='César';
 perform set_config('app.mechanic_id',actor::text,true);perform set_config('app.operation_id',gen_random_uuid()::text,true);perform set_config('app.reason','Fixture local anterior à migração de componentes',true);
 insert into public.locations(name,code,kind,active) values('LEGACY-COMPONENT-TEST','LEGACY-COMPONENT-TEST','workshop',true) returning id into loc;
 insert into public.part_catalog(name,part_number,unit,minimum_stock) values('LEGACY-PITOT','LEGACY-PITOT','un',0) returning id into cat;
 insert into public.aircraft(registration,status) values('PT-LGC','active') returning id into aircraft;
 for n in 1..3 loop
  insert into public.part_instances(catalog_id,serial_number,location_id,condition,documentation) values(cat,'LEGACY-COMP-'||n,loc,'serviceable','complete') returning id into u;
  -- Previous schema permitted duplicate aircraft positions. Preserve and report these rows.
  update public.part_instances set logistics='installed',aircraft_id=aircraft,position=case when n=3 then null else 'LEGACY-PITOT' end,location_id=null where id=u;
  insert into component_upgrade_test.units select id,version,created_at,aircraft_id,position from public.part_instances where id=u;
 end loop;
end$$;
