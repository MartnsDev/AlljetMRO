select tests.assert((select count(*)=3 from component_upgrade_test.units x join public.part_instances i using(id) where i.version=x.version and i.created_at=x.created_at and i.aircraft_id=x.aircraft_id and i.position is not distinct from x.position),'additive migration preserves all existing serialized rows and duplicate legacy positions');
select tests.assert((select count(*)=3 from component_upgrade_test.units x join public.component_installations e on e.part_id=x.id where e.legacy and e.installed_at is null and e.installed_by is null and e.closed_at is null and e.installation_snapshot->'unit'->>'serial_number' like 'LEGACY-COMP-%'),'legacy installations keep unknown physical dates and actors without fabricated evidence');
do $$declare x record;aircraft uuid;begin
 select aircraft_id into aircraft from component_upgrade_test.units limit 1;
 perform tests.comp_denied('component_install',tests.comp_base('component-c')||jsonb_build_object('aircraft_id',aircraft,'position','legacy-pitot','installed_at',(now() at time zone 'America/Sao_Paulo')::date),'COMPONENT_POSITION_OCCUPIED');
 for x in select e.*,i.version as part_version from public.component_installations e join component_upgrade_test.units u on u.id=e.part_id join public.part_instances i on i.id=e.part_id loop
  perform tests.comp('component_remove',jsonb_build_object('part_id',x.part_id,'version',x.part_version,'installation_id',x.id,'removed_at',(now() at time zone 'America/Sao_Paulo')::date,'destination_id',tests.id('location'),'condition','quarantine'));
 end loop;
 perform tests.assert((select count(*)=3 from public.component_installations e join component_upgrade_test.units u on u.id=e.part_id where e.closed_at is not null),'ambiguous legacy positions remain individually removable with original history');
end$$;
