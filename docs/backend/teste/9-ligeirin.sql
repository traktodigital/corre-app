-- Seu Ligeirin (partes/12-ligeirin.sql). Toda linha deve começar com OK.
-- Rodar conectado como `authenticator`, depois da parte 12 e dos testes 5, 7 e 8.
-- Alterna para `postgres` (= backend) para semear jornadas com horário fixo,
-- simular a virada do dia, publicar texto novo e testar a exclusão de conta.
\set QUIET on
\pset tuples_only on
\pset format unaligned
\set A '00000000-0000-0000-0000-0000000000a1'
\set B '00000000-0000-0000-0000-0000000000b1'

-- ── backend: jornadas e abastecimentos com horário fixo (Brasília, UTC-3)
\c - postgres
\set QUIET on
insert into jornadas (id, usuario_id, iniciada_em, encerrada_em, status, km_gps) values
  ('33333333-0000-0000-0000-000000000001', :'A', '2026-11-10 08:00-03', '2026-11-10 12:00-03', 'encerrada', 50),
  ('33333333-0000-0000-0000-000000000002', :'A', '2026-11-11 08:00-03', '2026-11-11 12:00-03', 'encerrada', 40),
  ('33333333-0000-0000-0000-000000000003', :'A', '2026-11-12 18:00-03', '2026-11-12 22:00-03', 'encerrada', 30),
  ('33333333-0000-0000-0000-000000000004', :'A', '2026-11-14 23:30-03', '2026-11-15 01:30-03', 'encerrada', 10),
  ('33333333-0000-0000-0000-000000000005', :'A', '2026-11-15 00:30-03', '2026-11-15 02:00-03', 'encerrada', 10),
  ('33333333-0000-0000-0000-000000000006', :'A', '2026-11-13 08:00-03', '2026-11-13 10:00-03', 'encerrada', 20),
  ('33333333-0000-0000-0000-000000000007', :'B', '2026-11-10 09:00-03', '2026-11-10 11:00-03', 'encerrada', 10);
insert into jornada_ganhos (jornada_id, usuario_id, app_id, valor, corridas) values
  ('33333333-0000-0000-0000-000000000001', :'A', 'ifood', 100, 8),
  ('33333333-0000-0000-0000-000000000002', :'A', 'ifood', 50, 4),
  ('33333333-0000-0000-0000-000000000002', :'A', '99', 70, 5),
  ('33333333-0000-0000-0000-000000000003', :'A', '99', 90, 6),
  ('33333333-0000-0000-0000-000000000004', :'A', 'ifood', 20, 2),
  ('33333333-0000-0000-0000-000000000005', :'A', 'ifood', 999, 1),
  ('33333333-0000-0000-0000-000000000006', :'A', 'rappi', null, null),
  ('33333333-0000-0000-0000-000000000007', :'B', 'ifood', 500, 20);
insert into abastecimentos (usuario_id, abastecido_em, combustivel, litros, valor_total, posto,
                            posto_cnpj, celula, odometro, foto_cupom) values
  (:'A', '2026-11-01 10:00-03', 'gasolina', 5, 30, 'Posto 1', '12345678000199', '-16.68,-49.25', 1000, 'c1'),
  (:'A', '2026-11-02 10:00-03', 'gasolina', 5, 30, 'Posto 2', '12345678000199', '-16.68,-49.25', 1100, 'c2'),
  (:'A', '2026-11-03 10:00-03', 'gasolina', 5, 30, 'Posto 3', '12345678000199', '-16.68,-49.25', 1200, 'c3'),
  (:'A', '2026-11-04 10:00-03', 'gasolina', 5, 30, 'Posto 4', '12345678000199', '-16.68,-49.25', 1300, 'c4'),
  (:'A', '2026-11-05 10:00-03', 'gasolina', 5, 30, 'Posto 5', '12345678000199', '-16.68,-49.25', 1400, 'c5'),
  (:'A', '2026-11-06 10:00-03', 'etanol', 4, 20, 'Posto 6', '12345678000199', '-16.68,-49.25', 1500, 'c6'),
  (:'A', '2026-11-07 23:30-03', 'gasolina', 2, 13, 'Posto 7', null, '-16.68,-49.25', 1600, null),
  (:'B', '2026-11-08 10:00-03', 'gasolina', 10, 60, 'Posto B', null, '-16.70,-49.30', 900, 'cb');

-- ── entregador A
\c - authenticator
\set QUIET on
create temp table ok (n serial, caso text, passou bool);
grant all on ok to authenticated, anon;
grant usage on sequence ok_n_seq to authenticated, anon;
set role authenticated;
-- Fuso da sessão bem longe do de Brasília: o banco não pode depender dele.
set timezone = 'Pacific/Kiritimati';
select set_config('request.jwt.claims', '{"sub":"' || :'A' || '","role":"authenticated"}', false);

insert into ok (caso, passou) values
('30 turnos no mesmo dia passam', (
   select count(*) = 30 and bool_and(pode)
     from (select ligeirin_consumir('turno') as pode from generate_series(1, 30)) x));
insert into ok (caso, passou) values
('31º turno do dia é recusado', not ligeirin_consumir('turno'));
insert into ok (caso, passou) values
('20 fotos no mesmo dia passam (contador separado dos turnos)', (
   select count(*) = 20 and bool_and(pode)
     from (select ligeirin_consumir('foto') as pode from generate_series(1, 20)) x));
insert into ok (caso, passou) values
('21ª foto do dia é recusada', not ligeirin_consumir('foto'));
insert into ok (caso, passou) values
('turno continua recusado depois das fotos', not ligeirin_consumir('turno')),
('tipo inválido é recusado', t($$select ligeirin_consumir('audio')$$) like 'erro%'),
('tipo nulo é recusado', t($$select ligeirin_consumir(null)$$) like 'erro%'),
('sem grant direto: ler o próprio contador', t($$select * from ligeirin_uso$$) like 'erro%'),
('sem grant direto: zerar o próprio contador', t($$update ligeirin_uso set turnos = 0$$) like 'erro%'),
('sem grant direto: apagar o contador', t($$delete from ligeirin_uso$$) like 'erro%'),
('sem grant direto: criar contador zerado',
   t($$insert into ligeirin_uso (usuario_id, dia) values ('$$ || :'A' || $$', current_date + 1)$$) like 'erro%');

set timezone = 'UTC';
insert into ok (caso, passou) values
('comparar_apps: só jornadas de app único, multi-app fica fora e é contada', coalesce((
   select (r->>'jornadas_multi_app')::int = 1 and jsonb_array_length(r->'apps') = 2
     from (select comparar_apps('2026-11-10', '2026-11-14') r) x), false)),
('comparar_apps: maior ganho/km primeiro, com km, horas, ganho/hora e por corrida', coalesce((
   select r->'apps'->0->>'app' = '99'
      and (r->'apps'->0->>'jornadas')::int = 1
      and (r->'apps'->0->>'ganho_km')::numeric = 3
      and (r->'apps'->0->>'ganho_hora')::numeric = 22.5
      and (r->'apps'->0->>'por_corrida')::numeric = 15
      and r->'apps'->1->>'app' = 'ifood'
      and (r->'apps'->1->>'jornadas')::int = 2
      and (r->'apps'->1->>'km')::numeric = 60
      and (r->'apps'->1->>'horas')::numeric = 6
      and (r->'apps'->1->>'ganho')::numeric = 120
      and (r->'apps'->1->>'ganho_km')::numeric = 2
      and (r->'apps'->1->>'ganho_hora')::numeric = 20
      and (r->'apps'->1->>'por_corrida')::numeric = 12
     from (select comparar_apps('2026-11-10', '2026-11-14') r) x), false)),
('comparar_apps: dia de Brasília (23:30 do dia 14 entra, 00:30 do dia 15 não)', coalesce((
   select not (r::text like '%999%')
      and (select (r2->'apps'->0->>'ganho')::numeric = 999
             from (select comparar_apps('2026-11-15', '2026-11-15') r2) y)
     from (select comparar_apps('2026-11-10', '2026-11-14') r) x), false)),
('comparar_apps: app marcado sem valor lançado fica fora', coalesce((
   select not (r::text like '%rappi%')
     from (select comparar_apps('2026-11-13', '2026-11-13') r) x), false)),
('comparar_apps: período sem jornada devolve lista vazia', coalesce((
   select r->'apps' = '[]'::jsonb and (r->>'jornadas_multi_app')::int = 0
     from (select comparar_apps('2020-01-01', '2020-01-31') r) x), false)),
('comparar_apps: fim antes do início é recusado', t($$select comparar_apps('2026-11-14', '2026-11-10')$$) like 'erro%'),
('comparar_apps: período nulo é recusado', t($$select comparar_apps(null, '2026-11-10')$$) like 'erro%'),
('comparar_apps: período acima de um ano é recusado', t($$select comparar_apps('2025-01-01', '2026-11-10')$$) like 'erro%'),
('listar_abastecimentos: os 5 mais recentes, do mais novo para o mais velho', coalesce((
   select jsonb_array_length(r) = 5
      and r->0->>'posto' = 'Posto 7' and r->4->>'posto' = 'Posto 3'
     from (select listar_abastecimentos(5) r) x), false)),
('listar_abastecimentos: data do dia de Brasília, preço/litro e sem_cupom', coalesce((
   select r->0->>'data' = '2026-11-07'
      and (r->0->>'preco_litro')::numeric = 6.5
      and (r->0->>'sem_cupom')::boolean
      and not (r->1->>'sem_cupom')::boolean
     from (select listar_abastecimentos(5) r) x), false)),
('listar_abastecimentos: sem foto, célula, CNPJ, odômetro nem dono no pacote', coalesce((
   select not exists (
            select 1 from jsonb_array_elements(r) e, jsonb_object_keys(e) k
             where k not in ('data', 'combustivel', 'litros', 'valor_total',
                             'preco_litro', 'posto', 'sem_cupom'))
     from (select listar_abastecimentos(50) r) x), false)),
('listar_abastecimentos: sem argumento traz 5', coalesce((
   select jsonb_array_length(listar_abastecimentos()) = 5), false)),
('listar_abastecimentos: limite 0 é recusado', t($$select listar_abastecimentos(0)$$) like 'erro%'),
('listar_abastecimentos: limite acima de 50 é recusado', t($$select listar_abastecimentos(51)$$) like 'erro%'),
('listar_abastecimentos: limite nulo é recusado', t($$select listar_abastecimentos(null)$$) like 'erro%');

insert into ok (caso, passou) values
('consentimento de IA: começa sem', not ligeirin_tem_consentimento()),
('texto de IA vigente (versão 1) legível pelo entregador',
   (select count(*) = 1 from textos_consentimento where finalidade = 'ligeirin_ia' and versao = '1')),
('texto cita o Archon, a leitura de foto e o que não vai',
   coalesce((select texto like '%Archon%' and texto like '%foto%' and texto like '%CPF%'
                and texto like '%localização%'
               from textos_consentimento where finalidade = 'ligeirin_ia' and versao = '1'), false)),
('consentir em versão inexistente é recusado', t($$select ligeirin_consentir(99)$$) like 'erro%'),
('consentir sem versão é recusado', t($$select ligeirin_consentir(null)$$) like 'erro%'),
('consentir na versão vigente', t($$select ligeirin_consentir(1)$$) = '1');
insert into ok (caso, passou) values
('consentimento de IA vale', ligeirin_tem_consentimento()),
('consentimento gravado em nome de A, versão 1, horário do servidor',
   coalesce((select usuario_id = :'A' and versao_texto = '1' and criado_em <= now()
               from consentimentos where finalidade = 'ligeirin_ia' and acao = 'aceitou'), false)),
('consentimento de IA não pode ser editado',
   t($$update consentimentos set acao = 'aceitou' where finalidade = 'ligeirin_ia'$$) like 'erro%'),
('revogar', t($$select ligeirin_revogar_consentimento()$$) = '1');
insert into ok (caso, passou) values
('depois de revogar, sem consentimento', not ligeirin_tem_consentimento());
insert into ok (caso, passou) values
('consentir de novo', t($$select ligeirin_consentir(1)$$) = '1');

insert into ok (caso, passou) values
('denunciar uma resposta',
   t($$select ligeirin_denunciar('turno-1', 'Rapaz, o iFood pagou 2,00 por km.', 'número errado')$$) = '1'),
('denunciar o mesmo turno de novo não dá erro',
   t($$select ligeirin_denunciar('turno-1', 'Rapaz, o iFood pagou 2,00 por km.', 'outro motivo')$$) = '1'),
('turno vazio é recusado', t($$select ligeirin_denunciar('   ', 'resposta', 'motivo')$$) like 'erro%'),
('resposta vazia é recusada', t($$select ligeirin_denunciar('turno-2', '', 'motivo')$$) like 'erro%'),
('resposta nula é recusada', t($$select ligeirin_denunciar('turno-2', null, 'motivo')$$) like 'erro%'),
('resposta acima de 4000 caracteres é recusada',
   t($$select ligeirin_denunciar('turno-2', repeat('a', 4001), 'motivo')$$) like 'erro%'),
('motivo acima de 500 caracteres é recusado',
   t($$select ligeirin_denunciar('turno-2', 'resposta', repeat('m', 501))$$) like 'erro%'),
('turno_id acima de 100 caracteres é recusado',
   t($$select ligeirin_denunciar(repeat('t', 101), 'resposta', 'motivo')$$) like 'erro%'),
('denúncia direto na tabela é recusada (só pela RPC)',
   t($$insert into ligeirin_denuncias (turno_id, resposta, motivo) values ('t', 'r', 'm')$$) like 'erro%'),
('denúncia não pode ser editada (append-only)',
   t($$update ligeirin_denuncias set motivo = 'outro'$$) like 'erro%'),
('denúncia não pode ser apagada (append-only)',
   t($$delete from ligeirin_denuncias$$) like 'erro%');
insert into ok (caso, passou) values
('denúncia em nome de A, horário do servidor, sem duplicar nem trocar o motivo',
   coalesce((select count(*) = 1
                and bool_and(usuario_id = :'A' and motivo = 'número errado'
                             and criado_em > now() - interval '1 minute')
               from ligeirin_denuncias), false));
insert into ok (caso, passou) values
('até 30 denúncias no dia', (
   select count(*) = 29
     from (select ligeirin_denunciar('turno-' || g, 'resposta', 'motivo') from generate_series(2, 30) g) x));
insert into ok (caso, passou) values
('31ª denúncia do dia é recusada', t($$select ligeirin_denunciar('turno-31', 'resposta', 'motivo')$$) like 'erro%');

-- ── entregador B (outro usuário)
select set_config('request.jwt.claims', '{"sub":"' || :'B' || '","role":"authenticated"}', false);
insert into ok (caso, passou) values
('limite de A não afeta B', ligeirin_consumir('turno')),
('comparar_apps de B não enxerga A', coalesce((
   select jsonb_array_length(r->'apps') = 1 and r->'apps'->0->>'app' = 'ifood'
      and (r->'apps'->0->>'ganho')::numeric = 500 and (r->>'jornadas_multi_app')::int = 0
     from (select comparar_apps('2026-11-10', '2026-11-14') r) x), false)),
('listar_abastecimentos de B não enxerga A', coalesce((
   select jsonb_array_length(r) = 1 and r->0->>'posto' = 'Posto B'
     from (select listar_abastecimentos(50) r) x), false)),
('B não herda o consentimento de IA de A', not ligeirin_tem_consentimento()),
('B não vê o consentimento de IA de A',
   (select count(*) = 0 from consentimentos where finalidade = 'ligeirin_ia')),
('B não vê as denúncias de A', (select count(*) = 0 from ligeirin_denuncias)),
('B denuncia o mesmo turno_id de A sem conflito',
   t($$select ligeirin_denunciar('turno-1', 'resposta', 'motivo')$$) = '1');

reset role;
set role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', false);
insert into ok (caso, passou) values
('anônimo não consome turno', t($$select ligeirin_consumir('turno')$$) like 'erro%'),
('anônimo não chama comparar_apps', t($$select comparar_apps('2026-11-10', '2026-11-14')$$) like 'erro%'),
('anônimo não chama listar_abastecimentos', t($$select listar_abastecimentos(5)$$) like 'erro%'),
('anônimo não consente', t($$select ligeirin_consentir(1)$$) like 'erro%'),
('anônimo não revoga', t($$select ligeirin_revogar_consentimento()$$) like 'erro%'),
('anônimo não checa consentimento', t($$select ligeirin_tem_consentimento()$$) like 'erro%'),
('anônimo não denuncia', t($$select ligeirin_denunciar('t', 'r', 'm')$$) like 'erro%'),
('anônimo não lê o contador', t($$select * from ligeirin_uso$$) like 'erro%'),
('anônimo não lê denúncias', t($$select * from ligeirin_denuncias$$) like 'erro%');

reset role;
select format('%-5s %s', case when passou then 'OK' else 'FALHA' end, caso) from ok order by n;

-- ── backend: confere o contador, simula a virada do dia e publica texto novo
\c - postgres
\set QUIET on
select format('%-5s %s', case when ok then 'OK' else 'FALHA' end, caso) from (values
  ('contador de A no dia de Brasília: 30 turnos e 20 fotos',
   coalesce((select dia = (now() at time zone 'America/Sao_Paulo')::date and turnos = 30 and fotos = 20
               from ligeirin_uso where usuario_id = :'A'), false)),
  ('23:59:59 em Brasília ainda é o mesmo dia',
   corre_dia_brasilia('2026-12-01 02:59:59+00') = '2026-11-30'),
  ('meia-noite em Brasília vira o dia',
   corre_dia_brasilia('2026-12-01 03:00:00+00') = '2026-12-01'),
  ('ligeirin_uso com RLS e sem política',
   (select relrowsecurity from pg_class where oid = 'public.ligeirin_uso'::regclass)
   and not exists (select 1 from pg_policy where polrelid = 'public.ligeirin_uso'::regclass)),
  ('entregador sem nenhum privilégio direto em ligeirin_uso',
   not has_table_privilege('authenticated', 'public.ligeirin_uso', 'select, insert, update, delete, truncate')
   and not has_table_privilege('anon', 'public.ligeirin_uso', 'select, insert, update, delete, truncate')),
  ('helpers internos fechados para o app',
   not has_function_privilege('authenticated', 'public.corre_dia_brasilia(timestamptz)', 'execute')
   and not has_function_privilege('authenticated', 'public.corre_ligeirin_versao_vigente()', 'execute')),
  ('versão do texto de IA fora do padrão inteiro é recusada',
   t($$insert into textos_consentimento (finalidade, versao, texto) values ('ligeirin_ia', 'v3', 'texto qualquer com tamanho suficiente')$$) like 'erro%'),
  ('finalidade da 3B continua aceita',
   t($$insert into textos_consentimento (finalidade, versao, texto) values ('3b_indenizacao', '3b-teste', 'texto qualquer com tamanho suficiente')$$) = '1')
) v(caso, ok);
delete from textos_consentimento where versao = '3b-teste';
update ligeirin_uso set dia = dia - 1 where usuario_id = :'A';
insert into textos_consentimento (finalidade, versao, texto)
values ('ligeirin_ia', '2', 'Texto novo do jurídico para o consentimento do Seu Ligeirin.');

\c - authenticator
\set QUIET on
create temp table ok (n serial, caso text, passou bool);
grant all on ok to authenticated, anon;
grant usage on sequence ok_n_seq to authenticated, anon;
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"' || :'A' || '","role":"authenticated"}', false);
insert into ok (caso, passou) values
('virada do dia: turno volta a passar', ligeirin_consumir('turno')),
('virada do dia: foto volta a passar', ligeirin_consumir('foto')),
('texto novo publicado: o aceite antigo deixa de valer', not ligeirin_tem_consentimento()),
('aceitar a versão antiga é recusado', t($$select ligeirin_consentir(1)$$) like 'erro%'),
('entregador não publica texto de consentimento',
   t($$insert into textos_consentimento (finalidade, versao, texto) values ('ligeirin_ia', '3', 'texto qualquer com tamanho suficiente')$$) like 'erro%'),
('aceitar a versão nova', t($$select ligeirin_consentir(2)$$) = '1');
insert into ok (caso, passou) values
('vale de novo com a versão nova', ligeirin_tem_consentimento());
reset role;
select format('%-5s %s', case when passou then 'OK' else 'FALHA' end, caso) from ok order by n;

-- ── backend (Edge Function excluir-conta)
\c - postgres
\set QUIET on
select format('%-5s %s', case when ok then 'OK' else 'FALHA' end, caso) from (values
  ('virada: ontem fica com 30/20 e hoje recomeça em 1/1',
   (select count(*) = 2
       and bool_or(dia = corre_dia_brasilia(now()) - 1 and turnos = 30 and fotos = 20)
       and bool_or(dia = corre_dia_brasilia(now()) and turnos = 1 and fotos = 1)
      from ligeirin_uso where usuario_id = :'A'))
) v(caso, ok);
delete from textos_consentimento where finalidade = 'ligeirin_ia' and versao = '2';
select corre_anonimizar_dados(:'A');
select format('%-5s %s', case when ok then 'OK' else 'FALHA' end, caso) from (values
  ('exclusão apaga o uso do Ligeirin', (select count(*) = 0 from ligeirin_uso where usuario_id = :'A')),
  ('exclusão apaga o consentimento de IA',
   (select count(*) = 0 from consentimentos where usuario_id = :'A' and finalidade = 'ligeirin_ia')),
  ('exclusão apaga as denúncias', (select count(*) = 0 from ligeirin_denuncias where usuario_id = :'A')),
  ('exclusão mantém a prova do consentimento da 3B (parte 11)',
   (select count(*) > 0 from consentimentos where usuario_id = :'A' and finalidade = '3b_indenizacao')),
  ('exclusão de A não toca no Ligeirin de B',
   (select count(*) = 1 from ligeirin_uso where usuario_id = :'B')
   and (select count(*) = 1 from ligeirin_denuncias where usuario_id = :'B')
   and (select count(*) = 1 from jornadas where usuario_id = :'B'))
) v(caso, ok);
