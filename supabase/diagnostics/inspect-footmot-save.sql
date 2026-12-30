-- FOOTMOT / Supabase read-only diagnostics
-- Run this in Supabase SQL Editor. These statements only inspect metadata;
-- they do not read or modify user football data.

-- 1) Exact signature, return type, security mode, and full definition of RPC.
select
  n.nspname as schema_name,
  p.proname as function_name,
  pg_get_function_identity_arguments(p.oid) as identity_arguments,
  pg_get_function_result(p.oid) as return_type,
  p.prosecdef as security_definer,
  p.provolatile as volatility,
  p.proconfig as function_settings,
  pg_get_functiondef(p.oid) as full_definition
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where p.proname = 'footmot_save'
order by n.nspname, pg_get_function_identity_arguments(p.oid);

-- 2) Columns and defaults for the two tables used by FOOTMOT sync/backup.
select
  table_schema, table_name, ordinal_position, column_name,
  data_type, udt_name, is_nullable, column_default
from information_schema.columns
where table_schema = 'public'
  and table_name in ('footmot_data', 'footmot_backups')
order by table_name, ordinal_position;

-- 3) Constraints and indexes on the sync head table.
select
  c.conname as constraint_name,
  c.contype as constraint_type,
  pg_get_constraintdef(c.oid) as definition
from pg_constraint c
join pg_class t on t.oid = c.conrelid
join pg_namespace n on n.oid = t.relnamespace
where n.nspname = 'public' and t.relname = 'footmot_data'
order by c.conname;

select
  schemaname, tablename, indexname, indexdef
from pg_indexes
where schemaname = 'public'
  and tablename in ('footmot_data', 'footmot_backups')
order by tablename, indexname;

-- 4) Row Level Security state and policies.
select
  n.nspname as schema_name,
  c.relname as table_name,
  c.relrowsecurity as rls_enabled,
  c.relforcerowsecurity as rls_forced
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in ('footmot_data', 'footmot_backups')
order by c.relname;

select
  schemaname, tablename, policyname, permissive,
  roles, cmd, qual, with_check
from pg_policies
where schemaname = 'public'
  and tablename in ('footmot_data', 'footmot_backups')
order by tablename, policyname;

-- 5) Effective ACL entries for the RPC and the two tables.
-- This includes explicit PUBLIC grants and makes missing grants visible.
select
  p.oid::regprocedure::text as function_signature,
  case when a.grantee = 0 then 'PUBLIC' else grantee.rolname end as grantee,
  grantor.rolname as grantor,
  a.privilege_type,
  a.is_grantable
from pg_proc p
cross join lateral aclexplode(
  coalesce(p.proacl, acldefault('f', p.proowner))
) as a
left join pg_roles grantee on grantee.oid = a.grantee
left join pg_roles grantor on grantor.oid = a.grantor
where p.proname = 'footmot_save'
order by function_signature, grantee, a.privilege_type;

select
  n.nspname as schema_name,
  c.relname as table_name,
  case when a.grantee = 0 then 'PUBLIC' else grantee.rolname end as grantee,
  grantor.rolname as grantor,
  a.privilege_type,
  a.is_grantable
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
cross join lateral aclexplode(
  coalesce(c.relacl, acldefault('r', c.relowner))
) as a
left join pg_roles grantee on grantee.oid = a.grantee
left join pg_roles grantor on grantor.oid = a.grantor
where n.nspname = 'public'
  and c.relname in ('footmot_data', 'footmot_backups')
  and c.relkind in ('r', 'p')
order by c.relname, grantee, a.privilege_type;
