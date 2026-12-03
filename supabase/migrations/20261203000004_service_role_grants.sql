-- New Supabase projects do not grant table privileges to service_role by default.
-- Grant only what the server side needs; everything else goes through security definer functions.
grant select on public.profiles to service_role;                 -- score-transfer reads the caller's age band
grant select, insert on public.eval_runs to service_role;        -- scripts/eval.ts stores a summary row
grant usage on sequence public.eval_runs_id_seq to service_role;
