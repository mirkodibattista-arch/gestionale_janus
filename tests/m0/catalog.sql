SELECT n.nspname AS schema, c.relname AS name, pg_get_userbyid(c.relowner) AS owner,
  c.relrowsecurity AS rls, c.relforcerowsecurity AS force_rls,
  (SELECT jsonb_agg(jsonb_build_object('name', a.attname, 'type', format_type(a.atttypid,a.atttypmod),
    'not_null', a.attnotnull, 'default', pg_get_expr(d.adbin,d.adrelid)) ORDER BY a.attnum)
    FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
    WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped) AS columns,
  (SELECT jsonb_agg(jsonb_build_object('name', k.conname, 'type', k.contype::text,
    'definition', pg_get_constraintdef(k.oid)) ORDER BY k.conname)
    FROM pg_constraint k WHERE k.conrelid=c.oid) AS constraints,
  (SELECT jsonb_agg(jsonb_build_object('definition', pg_get_indexdef(i.indexrelid),
    'backs_constraint', EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conindid=i.indexrelid
      AND k.conrelid=i.indrelid AND k.contype IN ('p','u','x'))) ORDER BY i.indexrelid)
    FROM pg_index i WHERE i.indrelid=c.oid) AS indexes
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname IN ('public','private','janus_privato') AND c.relkind IN ('r','p')
ORDER BY 1,2;
