#!/usr/bin/env bash
set -euo pipefail
# Uses PGHOST/PGPORT/PGUSER/PGPASSWORD. Never run against a production cluster.
if [[ "${RUN_DATABASE_TESTS:-}" != "1" ]]; then
  echo 'Set RUN_DATABASE_TESTS=1 and PGHOST/PGPORT for an isolated test cluster.' >&2; exit 1
fi
export PGDATABASE="lavilli_test_${$}_${RANDOM}"
[[ "$PGDATABASE" =~ ^lavilli_test_[0-9]+_[0-9]+$ ]] || exit 1
createdb "$PGDATABASE"
restore_database="${PGDATABASE}_restore"
backup_file="$(mktemp /tmp/lavilli-db-test.XXXXXX)"
trap 'dropdb --if-exists "$restore_database"; dropdb --if-exists "$PGDATABASE"; rm -f "$backup_file"' EXIT
psql -X -q -v ON_ERROR_STOP=1 -c "do \$\$begin if not exists(select from pg_roles where rolname='anon') then create role anon; end if; if not exists(select from pg_roles where rolname='authenticated') then create role authenticated; end if; if not exists(select from pg_roles where rolname='service_role') then create role service_role bypassrls; end if; end\$\$;"
# A Storage catalog stub validates bucket SQL only; it does not emulate Supabase Storage/RLS.
psql -X -q -v ON_ERROR_STOP=1 -c 'create schema storage; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);'
for migration in supabase/migrations/*.sql; do
  if [[ "$migration" == *installed_components.sql ]]; then psql -X -q -v ON_ERROR_STOP=1 -f supabase/tests/components_upgrade_seed.sql >/dev/null; fi
  psql -X -q -v ON_ERROR_STOP=1 -f "$migration"
done
psql -X -q -v ON_ERROR_STOP=1 -f supabase/tests/domain.sql >/dev/null
psql -X -q -v ON_ERROR_STOP=1 -f supabase/tests/stock_integrity.sql >/dev/null
psql -X -q -v ON_ERROR_STOP=1 -f supabase/tests/inventory.sql >/dev/null
psql -X -q -v ON_ERROR_STOP=1 -f supabase/tests/part_identity.sql >/dev/null
psql -X -q -v ON_ERROR_STOP=1 -f supabase/tests/components.sql >/dev/null
psql -X -q -v ON_ERROR_STOP=1 -f supabase/tests/components_upgrade.sql >/dev/null
psql -X -q -v ON_ERROR_STOP=1 -f supabase/tests/part_tracking.sql >/dev/null
psql -X -q -v ON_ERROR_STOP=1 -f supabase/tests/security.sql >/dev/null
# Two independent sessions race on the same tool and stock lot.
worker() { psql -X -q -v ON_ERROR_STOP=1 -c "$1" >/dev/null 2>&1; }
set +e
worker "select tests.call(jsonb_build_object('action','tool_checkout','data',jsonb_build_object('tool_id',tests.id('race_tool'),'destination','Oficina'),'reason','Corrida ferramenta A'));" & a=$!
worker "select tests.call(jsonb_build_object('action','tool_checkout','data',jsonb_build_object('tool_id',tests.id('race_tool'),'destination','Oficina'),'reason','Corrida ferramenta B'));" & b=$!
wait "$a"; ra=$?; wait "$b"; rb=$?
if [[ $((ra+rb)) -eq 0 || ( "$ra" != 0 && "$rb" != 0 ) ]]; then echo 'Tool race failed'; exit 1; fi
worker "select tests.call(jsonb_build_object('action','stock','data',jsonb_build_object('lot_id',tests.id('race_lot'),'kind','consume','quantity',8),'reason','Corrida estoque A'));" & a=$!
worker "select tests.call(jsonb_build_object('action','stock','data',jsonb_build_object('lot_id',tests.id('race_lot'),'kind','consume','quantity',8),'reason','Corrida estoque B'));" & b=$!
wait "$a"; ra=$?; wait "$b"; rb=$?
if [[ $((ra+rb)) -eq 0 || ( "$ra" != 0 && "$rb" != 0 ) ]]; then echo 'Stock race failed'; exit 1; fi
set -e
psql -X -q -v ON_ERROR_STOP=1 -c "select tests.assert((select count(*)=1 from public.tool_checkouts where tool_id=tests.id('race_tool') and returned_at is null),'one concurrent checkout');select tests.assert((select quantity=2 from public.stock_lots where id=tests.id('race_lot')),'nonnegative concurrent stock');"
# Same operation key racing must apply once.
worker "select tests.call(jsonb_build_object('action','stock','data',jsonb_build_object('lot_id',tests.id('race_lot'),'kind','receive','quantity',1),'reason','Idempotência concorrente'),'00000000-0000-4000-8000-000000000099');" & a=$!
worker "select tests.call(jsonb_build_object('action','stock','data',jsonb_build_object('lot_id',tests.id('race_lot'),'kind','receive','quantity',1),'reason','Idempotência concorrente'),'00000000-0000-4000-8000-000000000099');" & b=$!
wait "$a"; wait "$b"
psql -X -q -v ON_ERROR_STOP=1 -c "select tests.assert((select quantity=3 from public.stock_lots where id=tests.id('race_lot')),'concurrent retry applies once');"
# Inventory parent locking prevents closure from overtaking an in-flight count.
set +e
worker "select tests.call(jsonb_build_object('action','inventory_close','data',jsonb_build_object('id',tests.id('inventory-race-close')),'reason','Encerramento concorrente'));" & a=$!
worker "select tests.call(jsonb_build_object('action','inventory_count','data',jsonb_build_object('count_id',tests.id('inventory-race-close'),'lot_id',tests.id('inventory-race-new-lot'),'lot_version',1,'counted',0),'reason','Contagem concorrente'));" & b=$!
wait "$a"; ra=$?; wait "$b"; rb=$?
if [[ $((ra+rb)) -eq 0 || ( "$ra" != 0 && "$rb" != 0 ) ]]; then echo 'Inventory close/count race failed'; exit 1; fi
worker "select tests.call(jsonb_build_object('action','inventory_recount','data',jsonb_build_object('id',tests.id('inventory-race-recount-item'),'version',1,'lot_version',2,'counted',7),'reason','Recontagem concorrente'));" & a=$!
worker "select tests.call(jsonb_build_object('action','inventory_reconcile','data',jsonb_build_object('id',tests.id('inventory-race-recount-item'),'version',1),'reason','Conciliação concorrente'));" & b=$!
wait "$a"; ra=$?; wait "$b"; rb=$?
if [[ $((ra+rb)) -eq 0 || ( "$ra" != 0 && "$rb" != 0 ) ]]; then echo 'Inventory recount/reconcile race failed'; exit 1; fi
set -e
psql -X -q -v ON_ERROR_STOP=1 -c "select tests.assert(not exists(select 1 from public.physical_counts c join public.physical_count_items i on i.count_id=c.id where c.id=tests.id('inventory-race-close') and c.status='closed' and not i.reconciled),'closing cannot leave a pending count');select tests.assert((select (i.reconciled and i.counted=8 and l.quantity=8) or (not i.reconciled and i.counted=7 and l.quantity=10) from public.physical_count_items i join public.stock_lots l on l.id=i.lot_id where i.id=tests.id('inventory-race-recount-item')),'concurrent recount cannot change the values actually reconciled');"
# Two independent serials compete for the same aircraft position.
set +e
worker "select tests.comp('component_install',tests.comp_base('component-c')||jsonb_build_object('aircraft_id',tests.id('aircraft'),'position','RACE-POSITION','installed_at',(now() at time zone 'America/Sao_Paulo')::date));" & a=$!
worker "select tests.comp('component_install',tests.comp_base('component-race')||jsonb_build_object('aircraft_id',tests.id('aircraft'),'position',' race-position ','installed_at',(now() at time zone 'America/Sao_Paulo')::date));" & b=$!
wait "$a"; ra=$?; wait "$b"; rb=$?
if [[ $((ra+rb)) -eq 0 || ( "$ra" != 0 && "$rb" != 0 ) ]]; then echo 'Component position race failed'; exit 1; fi
set -e
psql -X -q -v ON_ERROR_STOP=1 -c "select tests.assert((select count(*)=1 from public.component_installations where position_key='race-position' and closed_at is null),'one installed component per position under concurrent requests');"
# The second replacement must fail if another operator already swapped the old unit.
psql -X -q -v ON_ERROR_STOP=1 -f supabase/tests/components_races.sql >/dev/null
set +e
worker "select tests.call(command) from tests.component_commands where name='A';" & a=$!
worker "select tests.call(command) from tests.component_commands where name='B';" & b=$!
wait "$a"; ra=$?; wait "$b"; rb=$?
if [[ $((ra+rb)) -eq 0 || ( "$ra" != 0 && "$rb" != 0 ) ]]; then echo 'Component replacement race failed'; exit 1; fi
set -e
psql -X -q -v ON_ERROR_STOP=1 -c "select tests.assert((select count(*)=1 from public.component_installations where position_key='race-position' and closed_at is null),'one replacement wins without partial stock movement');select tests.assert((select count(*)=2 from public.component_installations where position_key='race-position'),'concurrent substitutions retain one old and one new installation');"
pg_dump --format=custom --no-owner --schema=public --schema=private_security --file="$backup_file"
createdb "$restore_database"
PGDATABASE="$restore_database" psql -X -q -v ON_ERROR_STOP=1 -c "drop schema public;"
PGDATABASE="$restore_database" pg_restore --dbname="$restore_database" --no-owner --exit-on-error "$backup_file"
PGDATABASE="$restore_database" psql -X -q -v ON_ERROR_STOP=1 -c "do \$\$begin if not exists(select 1 from public.stock_lots where quantity=3) then raise exception 'Restore validation failed';end if;if has_function_privilege('anon','public.run_operation(uuid,uuid,uuid,text,jsonb)','EXECUTE') then raise exception 'Restore grants validation failed';end if;end\$\$;"
echo 'PASS: migrations, permissions, business rules, rollback, 7 concurrent races and database dump/restore.'
