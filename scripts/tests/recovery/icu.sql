SELECT 1/(coalesce((datlocprovider='i' AND datlocale='en-US' AND datcollate='en_US.UTF-8'
 AND datctype='en_US.UTF-8' AND pg_encoding_to_char(encoding)='UTF8'
 AND datcollversion='153.120' AND pg_database_collation_actual_version(oid)='153.120'),false)::int)
FROM pg_database WHERE datname=current_database();
SELECT 1/(coalesce((c.collprovider='i' AND c.colllocale='en-US' AND c.collversion='153.120'
 AND pg_collation_actual_version(c.oid)='153.120' AND EXISTS (
 SELECT FROM pg_index i WHERE i.indexrelid='public.lab_words_idx'::regclass
 AND i.indisvalid AND i.indisunique AND c.oid=ANY(i.indcollation))),false)::int)
FROM pg_collation c WHERE c.oid='public.lab_locale'::regcollation;
SELECT array_agg(label ORDER BY label COLLATE public.lab_locale),
       array_agg(label ORDER BY label) FROM public.lab_words;
