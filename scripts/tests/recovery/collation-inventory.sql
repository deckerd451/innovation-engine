-- Synthetic compatibility report only. No row reads, no DDL or version changes.
BEGIN READ ONLY;
SET LOCAL search_path=pg_catalog;
SELECT datlocprovider,datlocale,datcollate,datctype,datcollversion,
 pg_database_collation_actual_version(oid) FROM pg_database WHERE datname=current_database();
WITH objects AS (
  SELECT c.oid,c.relkind,n.nspname,c.relname
  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
), usages AS (
  SELECT 'attribute' AS kind,attrelid AS obj,attnum AS pos,attcollation AS coll
  FROM pg_attribute WHERE attnum>0 AND NOT attisdropped
  UNION ALL
  SELECT 'index',indexrelid,i.pos,i.coll FROM pg_index
  CROSS JOIN LATERAL unnest(indcollation) WITH ORDINALITY AS i(coll,pos)
  UNION ALL
  SELECT 'partition',partrelid,k.pos,k.coll FROM pg_partitioned_table
  CROSS JOIN LATERAL unnest(partcollation) WITH ORDINALITY AS k(coll,pos)
  UNION ALL
  SELECT 'dependency',objid,objsubid,refobjid FROM pg_depend
  WHERE classid='pg_class'::regclass AND refclassid='pg_collation'::regclass
)
SELECT DISTINCT kind,o.nspname,o.relname,pos,cn.nspname,c.collname,c.collprovider,
 c.colllocale,c.collisdeterministic,c.collversion,
 CASE WHEN c.collprovider='i' THEN pg_collation_actual_version(c.oid) END
FROM usages u JOIN objects o ON o.oid=u.obj JOIN pg_collation c ON c.oid=u.coll
JOIN pg_namespace cn ON cn.oid=c.collnamespace
WHERE c.collprovider IN ('i','d') ORDER BY 1,2,3,4,5,6;
ROLLBACK;
