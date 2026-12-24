begin;
alter table public.event_evidence_observations
  add constraint evidence_asserted_date_present check (date_status not in ('confirmed','inferred') or normalized_date is not null),
  add constraint evidence_inference_method_length check (year_inference_method is null or length(year_inference_method) <= 120);
commit;
