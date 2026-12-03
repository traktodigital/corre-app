-- (sem begin/commit: cada comando é idempotente, pode rodar de novo)
-- Parte 12: Seu Ligeirin no Archon, v1 (ADR-0010).
-- Rodar DEPOIS da parte 11 (usa textos_consentimento e consentimentos) e da
-- parte 10 (redefine corre_anonimizar_dados).
--
-- Regras:
--   - As Edge Functions `ligeirin` e `ligeirin-foto` chamam tudo daqui com o
--     token do próprio usuário. Nenhuma credencial do Supabase vai ao Archon (D1).
--   - Custo por usuário/dia (D9): ligeirin_consumir incrementa e checa num passo
--     só, por auth.uid() e dia de Brasília. A tabela de uso não tem grant direto.
--   - comparar_apps e listar_abastecimentos são SECURITY INVOKER: vale a RLS do
--     dono. Devolvem só números, nunca foto, célula, CNPJ ou identidade (§5).
--   - Consentimento de IA separado por finalidade (ADR-0003 D5): 'ligeirin_ia'.
--     Vale só para o texto vigente: publicar texto novo pede novo aceite.
--   - Denúncia de resposta da IA (política de conteúdo gerado por IA do Google
--     Play): append-only, só pela RPC, dono e horário do servidor.
--   - Exclusão de conta apaga uso, consentimento de IA e denúncias. A prova do
--     consentimento da 3B continua (parte 11).

-- ─── Dia de Brasília ────────────────────────────────────────────────────────
-- Brasil sem horário de verão desde 2019: o dia vira às 03:00 UTC.
create or replace function public.corre_dia_brasilia(_em timestamptz)
returns date
language sql stable set search_path = public
as $$
  select (_em at time zone 'America/Sao_Paulo')::date;
$$;
revoke all on function public.corre_dia_brasilia(timestamptz) from public, anon, authenticated;

-- ─── Uso por usuário/dia (D9) ───────────────────────────────────────────────
-- Sem grant e sem política: só ligeirin_consumir (security definer) escreve.
create table if not exists public.ligeirin_uso (
  usuario_id uuid not null,
  dia date not null,
  turnos smallint not null default 0 check (turnos >= 0),
  fotos smallint not null default 0 check (fotos >= 0),
  primary key (usuario_id, dia)
);
alter table public.ligeirin_uso enable row level security;
revoke all on public.ligeirin_uso from public, anon, authenticated;

-- true = pode seguir (já contado); false = limite do dia atingido.
-- Conta a tentativa: falha do Archon depois daqui não devolve o crédito.
-- ponytail: limites fixos (30 turnos, 20 fotos); o Léo confirma (ADR-0010 §9).
create or replace function public.ligeirin_consumir(_tipo text)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_ok boolean;
begin
  if v_uid is null then
    raise exception 'ligeirin: login necessario' using errcode = '42501';
  end if;
  if _tipo is null or _tipo not in ('turno', 'foto') then
    raise exception 'ligeirin: tipo invalido' using errcode = '22023';
  end if;

  insert into public.ligeirin_uso as u (usuario_id, dia, turnos, fotos)
  values (v_uid, public.corre_dia_brasilia(now()),
          (_tipo = 'turno')::int, (_tipo = 'foto')::int)
  on conflict (usuario_id, dia) do update
     set turnos = u.turnos + excluded.turnos,
         fotos = u.fotos + excluded.fotos
   where (excluded.turnos = 1 and u.turnos < 30)
      or (excluded.fotos = 1 and u.fotos < 20)
  returning true into v_ok;

  return coalesce(v_ok, false);
end;
$$;

revoke all on function public.ligeirin_consumir(text) from public, anon;
grant execute on function public.ligeirin_consumir(text) to authenticated;

-- ─── Pacote de contexto: comparativo entre apps (§5) ────────────────────────
-- Período em dias de Brasília, _inicio e _fim INCLUSIVOS (no máximo 367 dias).
-- Só jornadas encerradas com UM app e valor lançado (ADR-0002 §6b): com mais
-- de um app o km não separa. `jornadas_multi_app` diz quantas ficaram fora.
create or replace function public.comparar_apps(_inicio date, _fim date)
returns jsonb
language plpgsql stable security invoker set search_path = public
as $$
begin
  if _inicio is null or _fim is null or _fim < _inicio or _fim - _inicio > 366 then
    raise exception 'comparar_apps: periodo invalido' using errcode = '22023';
  end if;

  return (
    with j as (
      select jr.id,
             coalesce(jr.km_gps, (jr.odometro_fim - jr.odometro_inicio)::numeric, 0) as km,
             extract(epoch from jr.encerrada_em - jr.iniciada_em) / 3600 as horas
        from public.jornadas jr
       where jr.usuario_id = auth.uid()
         and jr.status = 'encerrada'
         and jr.iniciada_em >= (_inicio::timestamp at time zone 'America/Sao_Paulo')
         and jr.iniciada_em < ((_fim + 1)::timestamp at time zone 'America/Sao_Paulo')
    ), n as (
      select j.id, j.km, j.horas,
             count(*) as apps,
             min(g.app_id) as app_id,
             sum(g.valor) as valor,
             sum(g.corridas) as corridas,
             bool_and(g.valor is not null) as com_valor
        from j join public.jornada_ganhos g on g.jornada_id = j.id
       group by j.id, j.km, j.horas
    ), p as (
      select n.app_id,
             count(*) as jornadas,
             sum(n.km) as km,
             sum(n.horas) as horas,
             sum(n.valor) as ganho,
             sum(n.corridas) as corridas,
             round(sum(n.valor) filter (where n.km > 0) / nullif(sum(n.km), 0), 2) as ganho_km,
             round(sum(n.valor) / nullif(sum(n.horas), 0), 2) as ganho_hora,
             round(sum(n.valor) filter (where n.corridas > 0)
                   / nullif(sum(n.corridas), 0), 2) as por_corrida
        from n
       where n.apps = 1 and n.com_valor
       group by n.app_id
    )
    select jsonb_build_object(
      'inicio', _inicio,
      'fim', _fim,
      'jornadas_multi_app', (select count(*) from n where n.apps > 1),
      'apps', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'app', p.app_id,
                 'jornadas', p.jornadas,
                 'km', round(p.km, 1),
                 'horas', round(p.horas, 1),
                 'ganho', p.ganho,
                 'corridas', p.corridas,
                 'ganho_km', p.ganho_km,
                 'ganho_hora', p.ganho_hora,
                 'por_corrida', p.por_corrida)
               order by p.ganho_km desc nulls last, p.ganho desc)
          from p), '[]'::jsonb)
    )
  );
end;
$$;

revoke all on function public.comparar_apps(date, date) from public, anon;
grant execute on function public.comparar_apps(date, date) to authenticated;

-- ─── Pacote de contexto: últimos abastecimentos (§5) ────────────────────────
-- Mais recente primeiro. `data` é o dia de Brasília. Sem foto, célula, CNPJ
-- nem odômetro: o Ligeirin só precisa de data, litros, preço e posto.
create or replace function public.listar_abastecimentos(_limite integer default 5)
returns jsonb
language plpgsql stable security invoker set search_path = public
as $$
begin
  if _limite is null or _limite < 1 or _limite > 50 then
    raise exception 'listar_abastecimentos: limite invalido' using errcode = '22023';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'data', (a.abastecido_em at time zone 'America/Sao_Paulo')::date,
             'combustivel', a.combustivel,
             'litros', a.litros,
             'valor_total', a.valor_total,
             'preco_litro', a.preco_litro,
             'posto', a.posto,
             'sem_cupom', a.sem_cupom)
           order by a.abastecido_em desc)
      from (select ab.abastecido_em, ab.combustivel, ab.litros, ab.valor_total,
                   ab.preco_litro, ab.posto, ab.sem_cupom
              from public.abastecimentos ab
             where ab.usuario_id = auth.uid()
             order by ab.abastecido_em desc
             limit _limite) a), '[]'::jsonb);
end;
$$;

revoke all on function public.listar_abastecimentos(integer) from public, anon;
grant execute on function public.listar_abastecimentos(integer) to authenticated;

-- ─── Consentimento de IA (ADR-0003 D5, finalidade 'ligeirin_ia') ────────────
-- Reaproveita as tabelas versionadas da parte 11. Versão da finalidade
-- 'ligeirin_ia' é um inteiro (1, 2, ...). Para publicar o texto do jurídico,
-- INSERIR a versão seguinte; todo mundo precisa aceitar de novo:
--   insert into public.textos_consentimento (finalidade, versao, texto)
--   values ('ligeirin_ia', '2', '<texto>');
do $$
declare
  c record;
begin
  for c in
    select conrelid::regclass as tabela, conname
      from pg_constraint
     where conrelid in ('public.textos_consentimento'::regclass, 'public.consentimentos'::regclass)
       and contype = 'c'
       and pg_get_constraintdef(oid) like '%finalidade%'
  loop
    execute format('alter table %s drop constraint %I', c.tabela, c.conname);
  end loop;
end $$;
alter table public.textos_consentimento
  add constraint textos_consentimento_finalidade_check
  check (finalidade in ('3b_indenizacao', 'ligeirin_ia'));
alter table public.textos_consentimento
  add constraint corre_textos_versao_ligeirin
  check (finalidade <> 'ligeirin_ia' or versao ~ '^[1-9][0-9]{0,8}$');
alter table public.consentimentos
  add constraint consentimentos_finalidade_check
  check (finalidade in ('3b_indenizacao', 'ligeirin_ia'));

-- Texto provisório até o jurídico revisar (ADR-0010 §9).
insert into public.textos_consentimento (finalidade, versao, texto) values (
  'ligeirin_ia', '1',
  'Ao tocar em Aceitar e ativar, você autoriza a Trakto Digital, pelo app CORRE, a usar o Seu Ligeirin, '
  || 'um assistente de inteligência artificial (IA). Para responder, o app envia à plataforma Archon, '
  || 'que opera o assistente para a Trakto com modelos de IA da OpenAI, resumos em números das suas jornadas: quilômetros, tempo, '
  || 'ganhos por app, gastos e abastecimentos (data, litros, preço e posto), além das mensagens que '
  || 'você escrever no chat. Esses resumos vão sem seu nome, CPF, telefone, placa, fotos ou localização. '
  || 'Não escreva no chat dados pessoais, como CPF ou endereço. '
  || 'Quando você pedir para ler uma foto (painel, cupom ou comprovante), a imagem é enviada a um modelo '
  || 'de visão de IA da OpenAI só para ler os dados, e o resultado volta como sugestão para você conferir antes '
  || 'de salvar. As respostas são geradas por IA e podem ter erros: confira antes de decidir. '
  || 'Você pode denunciar qualquer resposta pelo app e revogar esta autorização quando quiser na tela do '
  || 'Seu Ligeirin, em Desligar o Seu Ligeirin. Ao excluir sua conta, a conversa e a memória do assistente '
  || 'no Archon também são apagadas.'
) on conflict (finalidade, versao) do nothing;

-- Privada: só as funções security definer abaixo usam.
create or replace function public.corre_ligeirin_versao_vigente()
returns text
language sql stable security definer set search_path = public
as $$
  select t.versao
    from public.textos_consentimento t
   where t.finalidade = 'ligeirin_ia'
   order by t.criado_em desc, t.versao desc
   limit 1;
$$;
revoke all on function public.corre_ligeirin_versao_vigente() from public, anon, authenticated;

-- _versao = a versão do texto que o app mostrou. Só a vigente é aceita.
create or replace function public.ligeirin_consentir(_versao integer)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_vigente text := public.corre_ligeirin_versao_vigente();
begin
  if v_uid is null then
    raise exception 'ligeirin: login necessario' using errcode = '42501';
  end if;
  if _versao is null or not exists (
    select 1 from public.textos_consentimento
     where finalidade = 'ligeirin_ia' and versao = _versao::text
  ) then
    raise exception 'ligeirin: versao de consentimento inexistente' using errcode = '22023';
  end if;
  if v_vigente is distinct from _versao::text then
    raise exception 'ligeirin: versao de consentimento desatualizada' using errcode = 'P0001';
  end if;
  insert into public.consentimentos (usuario_id, finalidade, acao, versao_texto)
  values (v_uid, 'ligeirin_ia', 'aceitou', v_vigente);
end;
$$;

-- Revogar é sempre permitido, mesmo sem ter aceitado antes.
create or replace function public.ligeirin_revogar_consentimento()
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_vigente text := public.corre_ligeirin_versao_vigente();
begin
  if v_uid is null then
    raise exception 'ligeirin: login necessario' using errcode = '42501';
  end if;
  if v_vigente is null then
    raise exception 'ligeirin: sem texto de consentimento vigente' using errcode = 'P0001';
  end if;
  insert into public.consentimentos (usuario_id, finalidade, acao, versao_texto)
  values (v_uid, 'ligeirin_ia', 'revogou', v_vigente);
end;
$$;

-- true só se a última ação foi aceitar E foi no texto vigente.
create or replace function public.ligeirin_tem_consentimento()
returns boolean
language sql stable security definer set search_path = public
as $$
  select coalesce((
    select c.acao = 'aceitou' and c.versao_texto = public.corre_ligeirin_versao_vigente()
      from public.consentimentos c
     where c.usuario_id = auth.uid() and c.finalidade = 'ligeirin_ia'
     order by c.criado_em desc, c.id desc
     limit 1), false);
$$;

revoke all on function public.ligeirin_consentir(integer) from public, anon;
revoke all on function public.ligeirin_revogar_consentimento() from public, anon;
revoke all on function public.ligeirin_tem_consentimento() from public, anon;
grant execute on function public.ligeirin_consentir(integer) to authenticated;
grant execute on function public.ligeirin_revogar_consentimento() to authenticated;
grant execute on function public.ligeirin_tem_consentimento() to authenticated;

-- ─── Denúncia de resposta da IA (append-only) ───────────────────────────────
-- 1 linha = o entregador denunciou a resposta de um turno. A resposta pode ter
-- o primeiro nome (o proxy troca {nome}), por isso some na exclusão de conta.
-- O mesmo turno denunciado de novo não duplica. Revisão: aplicar/13-denuncias-ligeirin.sql.
create table if not exists public.ligeirin_denuncias (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null default auth.uid(),
  turno_id text not null check (char_length(turno_id) between 1 and 100),
  resposta text not null check (char_length(resposta) between 1 and 4000),
  motivo text not null check (char_length(motivo) between 1 and 500),
  criado_em timestamptz not null default now(),
  unique (usuario_id, turno_id)
);
create index if not exists corre_ligeirin_denuncias_usuario_idx
  on public.ligeirin_denuncias (usuario_id, criado_em desc);

alter table public.ligeirin_denuncias enable row level security;
drop policy if exists corre_ligeirin_denuncias_ler on public.ligeirin_denuncias;
create policy corre_ligeirin_denuncias_ler on public.ligeirin_denuncias
  for select to authenticated using (usuario_id = (select auth.uid()));
revoke all on public.ligeirin_denuncias from public, anon, authenticated;
grant select on public.ligeirin_denuncias to authenticated;

-- ponytail: teto de 30 denúncias por dia contra enchente da tabela.
create or replace function public.ligeirin_denunciar(_turno_id text, _resposta text, _motivo text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_turno text := btrim(_turno_id);
  v_resposta text := btrim(_resposta);
  v_motivo text := btrim(_motivo);
begin
  if v_uid is null then
    raise exception 'ligeirin: login necessario' using errcode = '42501';
  end if;
  if coalesce(char_length(v_turno), 0) not between 1 and 100
  or coalesce(char_length(v_resposta), 0) not between 1 and 4000
  or coalesce(char_length(v_motivo), 0) not between 1 and 500 then
    raise exception 'ligeirin: denuncia invalida' using errcode = '22023';
  end if;
  if (select count(*) from public.ligeirin_denuncias
       where usuario_id = v_uid
         and criado_em >= (public.corre_dia_brasilia(now())::timestamp
                           at time zone 'America/Sao_Paulo')) >= 30 then
    raise exception 'ligeirin: limite diario de denuncias' using errcode = 'P0001';
  end if;
  insert into public.ligeirin_denuncias (usuario_id, turno_id, resposta, motivo)
  values (v_uid, v_turno, v_resposta, v_motivo)
  on conflict (usuario_id, turno_id) do nothing;
end;
$$;

revoke all on function public.ligeirin_denunciar(text, text, text) from public, anon;
grant execute on function public.ligeirin_denunciar(text, text, text) to authenticated;

-- ─── Exclusão de conta (redefine a versão da parte 10) ──────────────────────
-- A conversa e a memória no Archon a Edge Function `ligeirin-excluir` apaga pela
-- API do Archon, chamada pelo app antes da excluir_minha_conta (ADR-0010 §6).
create or replace function public.corre_anonimizar_dados(_usuario_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  update public.resgates set status = 'cancelado'
   where usuario_id = _usuario_id and status = 'gerado';
  update public.usuarios
     set nome = 'Conta excluída', email = null, cpf = null, telefone = null,
         foto_url = null, placa = null
   where id = _usuario_id;
  update public.solicitacoes_filiacao
     set nome = 'Conta excluída', cpf = null, telefone = null, placa = null
   where usuario_id = _usuario_id;
  update public.associados set status = 'desligado'
   where usuario_id = _usuario_id;
  delete from public.papeis_usuario where usuario_id = _usuario_id;
  delete from public.abastecimentos where usuario_id = _usuario_id;
  delete from public.jornadas where usuario_id = _usuario_id;
  delete from public.contatos_emergencia where usuario_id = _usuario_id;
  delete from public.emergencia_eventos where usuario_id = _usuario_id;
  delete from public.ligeirin_uso where usuario_id = _usuario_id;
  delete from public.ligeirin_denuncias where usuario_id = _usuario_id;
  delete from public.consentimentos
   where usuario_id = _usuario_id and finalidade = 'ligeirin_ia';
end;
$$;

revoke all on function public.corre_anonimizar_dados(uuid)
  from public, anon, authenticated, service_role;

notify pgrst, 'reload schema';
