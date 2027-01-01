-- Task events: only the claiming agent session may append. LOCAL disposable stack only.
begin;

create extension if not exists pgtap with schema extensions;

select plan(24);

create function pg_temp.act_as_user(sub text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', sub, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;
create function pg_temp.act_as_client() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  execute 'set local role anon';
end;
$$;
create function pg_temp.h(seed text) returns text language sql as $$ select md5(seed) || md5(seed || ':2') $$;
create temp table ids (name text primary key, value text) on commit drop;
create function pg_temp.id(n text) returns text language sql as $$ select value from ids where name = n $$;
create function pg_temp.put(n text, v text) returns text language sql as $$
  insert into ids values (n, v) on conflict (name) do update set value = excluded.value returning value;
$$;
create function pg_temp.task_status(t text) returns text language sql security definer as $$
  select status from public.tasks where id = t
$$;
grant select, insert, update on ids to anon, authenticated;
grant execute on all functions in schema pg_temp to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Fixtures
-- A: controller C (s_c), controller C2 (s_c2), agents G1 (s_g1), G2 (s_g2)
--    links: L1 = s_c -> s_g1 (active), L2 = s_c2 -> s_g2 (active)
-- B: controller BC (s_bc), agent BG (s_bg), link LB (active)
-- ---------------------------------------------------------------------------
select pg_temp.act_as_user('user_TaskAlice01');
select public.provision_current_user('Alice', null);
select pg_temp.put('a_user', (select id from public.users));
select pg_temp.put('a_c',  public.register_connection('chatgpt', 'controller', null, pg_temp.h('a-c'), 'tlc_acaaaa') ->> 'id');
select pg_temp.put('a_c2', public.register_connection('chatgpt', 'controller', null, pg_temp.h('a-c2'), 'tlc_ac2aaa') ->> 'id');
select pg_temp.put('a_g1', public.register_connection('claude-code', 'agent', null, pg_temp.h('a-g1'), 'tlc_ag1aaa') ->> 'id');
select pg_temp.put('a_g2', public.register_connection('claude-code', 'agent', null, pg_temp.h('a-g2'), 'tlc_ag2aaa') ->> 'id');
reset role;
select pg_temp.act_as_user('user_TaskBob0002');
select public.provision_current_user('Bob', null);
select public.register_connection('chatgpt', 'controller', null, pg_temp.h('b-c'), 'tlc_bcaaaa');
select public.register_connection('claude-code', 'agent', null, pg_temp.h('b-g'), 'tlc_bgaaaa');
reset role;

select pg_temp.act_as_client();
select pg_temp.put('s_c',  public.register_session(pg_temp.h('a-c'),  'Plan', null, 'c') ->> 'id');
select pg_temp.put('s_c2', public.register_session(pg_temp.h('a-c2'), 'Plan 2', null, 'c2') ->> 'id');
select pg_temp.put('s_g1', public.register_session(pg_temp.h('a-g1'), 'repo', null, 'g1') ->> 'id');
select pg_temp.put('s_g2', public.register_session(pg_temp.h('a-g2'), 'repo 2', null, 'g2') ->> 'id');
select pg_temp.put('s_bc', public.register_session(pg_temp.h('b-c'),  null, null, 'bc') ->> 'id');
select pg_temp.put('s_bg', public.register_session(pg_temp.h('b-g'),  null, null, 'bg') ->> 'id');
select pg_temp.put('l1', public.request_pairing(pg_temp.h('a-c'), pg_temp.id('s_c'), pg_temp.id('s_g1')) ->> 'id');
select public.approve_pairing(pg_temp.h('a-g1'), pg_temp.id('s_g1'), pg_temp.id('l1'));
select pg_temp.put('l2', public.request_pairing(pg_temp.h('a-c2'), pg_temp.id('s_c2'), pg_temp.id('s_g2')) ->> 'id');
select public.approve_pairing(pg_temp.h('a-g2'), pg_temp.id('s_g2'), pg_temp.id('l2'));
select pg_temp.put('lb', public.request_pairing(pg_temp.h('b-c'), pg_temp.id('s_bc'), pg_temp.id('s_bg')) ->> 'id');
select public.approve_pairing(pg_temp.h('b-g'), pg_temp.id('s_bg'), pg_temp.id('lb'));
reset role;

select pg_temp.act_as_client();
select pg_temp.put('t1', public.create_task(pg_temp.h('a-c'), pg_temp.id('s_c'), pg_temp.id('l1'), 'one', 'c') ->> 'task_id');
select pg_temp.put('t2', public.create_task(pg_temp.h('a-c'), pg_temp.id('s_c'), pg_temp.id('l1'), 'two', 'c') ->> 'task_id');

reset role;
-- A write by `who` (credential seed) through session `s`.
create function pg_temp.ev(who text, s text, t text, claim text, kind text default 'note',
                           speaker text default 'claude_code', payload jsonb default null)
returns jsonb language sql as $$
  select public.record_task_event(pg_temp.h(who), pg_temp.id(s), pg_temp.id(t), claim, speaker, kind, null, payload)
$$;
create function pg_temp.events(t text) returns int language sql security definer as $$
  select count(*)::int from public.task_events where task_id = pg_temp.id(t)
$$;
grant execute on function pg_temp.ev(text, text, text, text, text, text, jsonb), pg_temp.events(text) to anon, authenticated;
select pg_temp.act_as_client();

-- Unclaimed
select throws_ok($$ select pg_temp.ev('a-g1', 's_g1', 't1', 'w1') $$,
  '55000', 'task is not claimed by this worker', 'an unclaimed task accepts no events');
select public.claim_task(pg_temp.h('a-g1'), pg_temp.id('s_g1'), pg_temp.id('t1'), 'w1');

-- Cross-user and cross-connection
select throws_ok($$ select pg_temp.ev('b-g', 's_bg', 't1', 'w1') $$,
  'P0002', 'task not found', 'User B cannot write to User A task, even knowing the claim ref');
select throws_ok($$ select pg_temp.ev('b-g', 's_g1', 't1', 'w1') $$,
  'P0002', 'session not found', 'User B cannot write through User A session');
select throws_ok($$ select pg_temp.ev('a-g2', 's_g2', 't1', 'w1') $$,
  'P0002', 'task not found', 'another agent connection of the same owner cannot write');
select throws_ok($$ select pg_temp.ev('a-c', 's_c', 't1', 'w1') $$,
  '42501', null, 'a controller cannot write events');
select throws_ok($$ select pg_temp.ev('nobody', 's_g1', 't1', 'w1') $$,
  '28000', null, 'an unknown credential cannot write events');
select throws_ok($$ select pg_temp.ev('a-g1', 's_g1', 't1', 'w2') $$,
  '55000', 'task is not claimed by this worker', 'a wrong claim ref is rejected');

-- Speaker, payload and closing events on an open task
select throws_ok($$ select pg_temp.ev('a-g1', 's_g1', 't1', 'w1', 'note', 'user') $$,
  '22023', 'invalid speaker', 'a runtime cannot speak as the user');
select throws_ok($$ select pg_temp.ev('a-g1', 's_g1', 't1', 'w1', 'note', 'chatgpt') $$,
  '22023', 'invalid speaker', 'a runtime cannot speak as ChatGPT');
select throws_ok($$ select pg_temp.ev('a-g1', 's_g1', 't1', 'w1', 'note', 'system',
  jsonb_build_object('x', repeat('y', 5000))) $$, '22023', null, 'oversized payload rejected');
select throws_ok($$ select pg_temp.ev('a-g1', 's_g1', 't1', 'w1', 'task_completed') $$,
  '55000', null, 'an open task cannot be announced as completed');
select lives_ok($$ select pg_temp.ev('a-g1', 's_g1', 't1', 'w1', 'task_started') $$,
  'the claiming session writes an event');
select is(pg_temp.events('t1'), 1, 'only the legitimate event was stored');

-- After completion
select public.complete_task(pg_temp.h('a-g1'), pg_temp.id('s_g1'), pg_temp.id('t1'), 'w1', 'done');
select throws_ok($$ select pg_temp.ev('a-g1', 's_g1', 't1', 'w1', 'note') $$,
  '55000', null, 'a finished task accepts no free-form events');
select throws_ok($$ select pg_temp.ev('a-g1', 's_g1', 't1', 'w1', 'task_failed', 'system') $$,
  '55000', null, 'a completed task cannot be announced as failed');
select lives_ok($$ select pg_temp.ev('a-g1', 's_g1', 't1', 'w1', 'task_completed') $$,
  'the closing event is accepted after completion');
select throws_ok($$ select pg_temp.ev('a-g1', 's_g1', 't1', 'w1', 'task_completed') $$,
  '55000', null, 'the closing event is accepted only once');

-- After failure
select public.claim_task(pg_temp.h('a-g1'), pg_temp.id('s_g1'), pg_temp.id('t2'), 'w1');
select public.fail_task(pg_temp.h('a-g1'), pg_temp.id('s_g1'), pg_temp.id('t2'), 'w1', 'boom');
select lives_ok($$ select pg_temp.ev('a-g1', 's_g1', 't2', 'w1', 'task_failed', 'system') $$,
  'the failure event is accepted after failure');
reset role;

-- Read side and grants
select pg_temp.act_as_user('user_TaskAlice01');
select is((select count(*)::int from public.task_events), 3, 'the owner reads their events');
select throws_ok(
  $$ insert into public.task_events (task_id, owner_user_id, speaker, event_type)
     values (pg_temp.id('t1'), pg_temp.id('a_user'), 'user', 'x') $$,
  '42501', null, 'no direct INSERT for a signed-in user');
reset role;
select pg_temp.act_as_user('user_TaskBob0002');
select is((select count(*)::int from public.task_events), 0, 'User B reads none of User A events');
reset role;
select ok(has_function_privilege('anon', 'public.record_task_event(text,text,text,text,text,text,text,jsonb)', 'execute'),
  'credential callers can execute the RPC');
select ok(not has_function_privilege('authenticated', 'public.record_task_event(text,text,text,text,text,text,text,jsonb)', 'execute'),
  'dashboard sessions cannot');
select ok(not has_table_privilege('anon', 'public.task_events', 'insert'), 'anon cannot INSERT directly');

select * from finish();
rollback;
