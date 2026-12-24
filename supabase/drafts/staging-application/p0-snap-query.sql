select 'events_editorial'::text as k, md5(coalesce(string_agg((to_jsonb(e) - 'archived_at' - 'updated_at')::text, '|' order by e.id), '')) as v from public.events e
union all select 'events_archive_state', md5(coalesce(string_agg(e.id::text || ':' || coalesce(e.archived_at::text, '-') || ':' || e.updated_at::text, '|' order by e.id), '')) from public.events e
union all select 'events_archive_table', md5(coalesce(string_agg(t::text, '|' order by t::text), '')) from public.events_archive t
union all select 'candidates', md5(coalesce(string_agg(to_jsonb(c)::text, '|' order by c.id), '')) from public.event_candidates c
union all select 'identity_links', md5(coalesce(string_agg(to_jsonb(l)::text, '|' order by l.id), '')) from public.event_candidate_identity_links l
union all select 'identity_syncs', md5(coalesce(string_agg(to_jsonb(s)::text, '|' order by s.id), '')) from public.event_candidate_identity_syncs s
union all select 'decisions', md5(coalesce(string_agg(to_jsonb(d)::text, '|' order by d.id), '')) from public.automatic_publishing_decisions d
union all select 'config', md5(coalesce(string_agg(to_jsonb(c)::text, '|'), '')) from public.automatic_publishing_config c
union all select 'config_history', md5(coalesce(string_agg(to_jsonb(h)::text, '|' order by h.revision), '')) from public.automatic_publishing_config_history h
