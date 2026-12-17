select tests.create('part_instances',jsonb_build_object('catalog_id',tests.id('part'),'serial_number','COMP-REPLACE-RACE-A','location_id',tests.id('location'),'condition','serviceable','documentation','complete'),'component-replace-race-a');
select tests.create('part_instances',jsonb_build_object('catalog_id',tests.id('part'),'serial_number','COMP-REPLACE-RACE-B','location_id',tests.id('location'),'condition','serviceable','documentation','complete'),'component-replace-race-b');
create table tests.component_commands(name text,command jsonb);
insert into tests.component_commands
select x.name,jsonb_build_object('action','component_replace','reason','Substituição concorrente TESTE','data',jsonb_build_object('part_id',i.id,'version',i.version,'installation_id',e.id,'replacement_id',tests.id(x.replacement),'replacement_version',1,'removed_at',(now() at time zone 'America/Sao_Paulo')::date,'installed_at',(now() at time zone 'America/Sao_Paulo')::date,'destination_id',tests.id('receiving'),'condition','quarantine'))
from public.component_installations e join public.part_instances i on i.id=e.part_id cross join (values ('A','component-replace-race-a'),('B','component-replace-race-b'))x(name,replacement)
where e.position_key='race-position' and e.closed_at is null;
