-- Task events are written through a credential RPC instead of the privileged
-- client (additive to 20261019000000_task_events.sql).
--
-- The database derives owner, connection and session from the credential, and
-- the caller must hold the task's claim. A runtime speaks only for itself
-- ('claude_code') or for ThreadLink ('system'): 'user' and 'chatgpt' stay valid
-- column values but cannot be written with a connection credential.

create function public.record_task_event(
  p_token_hash text,
  p_session_id text,
  p_task_id text,
  p_claim_ref text,
  p_speaker text,
  p_event_type text,
  p_content text default null,
  p_payload jsonb default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_connection public.connections := threadlink_private.require_connection(p_token_hash);
  v_session public.session_bindings := threadlink_private.require_role_session(v_connection, p_session_id, 'agent');
  -- Only the task's exact target session gets past this; it also sweeps the
  -- task (an expired lease loses its claim) and locks the row.
  v_task public.tasks := threadlink_private.require_target_task(v_session, p_task_id);
begin
  if p_speaker is null or p_speaker not in ('claude_code', 'system') then
    raise exception 'invalid speaker' using errcode = '22023';
  end if;
  if p_payload is not null
     and (jsonb_typeof(p_payload) <> 'object' or octet_length(p_payload::text) > 4096) then
    raise exception 'payload must be an object of at most 4 KB' using errcode = '22023';
  end if;
  if v_task.claim_ref is null or v_task.claim_ref is distinct from p_claim_ref then
    raise exception 'task is not claimed by this worker' using errcode = '55000';
  end if;

  if v_task.status in ('claimed', 'working') then
    if p_event_type in ('task_completed', 'task_failed') then
      raise exception 'task is %', v_task.status using errcode = '55000';
    end if;
  elsif v_task.status in ('completed', 'failed') then
    -- The runtime reports after it finishes, and its sends are not ordered: a
    -- finished task accepts its start and its own closing event, once each.
    if p_event_type is null
       or p_event_type not in ('task_started', 'task_' || v_task.status)
       or exists (select 1 from public.task_events e
                  where e.task_id = v_task.id and e.event_type = p_event_type) then
      raise exception 'task is %', v_task.status using errcode = '55000';
    end if;
  else
    raise exception 'task is %', v_task.status using errcode = '55000';
  end if;

  insert into public.task_events
    (task_id, owner_user_id, speaker, event_type, content, payload)
  values
    (v_task.id, v_task.owner_user_id, p_speaker, p_event_type, p_content, p_payload);
  return jsonb_build_object('task_id', v_task.id);
end;
$$;

revoke all on function public.record_task_event(text, text, text, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.record_task_event(text, text, text, text, text, text, text, jsonb) to anon;
