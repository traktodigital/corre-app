select 'tabelas do Ligeirin (esperado 2)' k, count(*)::text v from pg_tables
 where schemaname = 'public' and tablename in ('ligeirin_uso', 'ligeirin_denuncias')
union all
select 'RLS ligado (esperado 2)', count(*)::text from pg_class
 where relnamespace = 'public'::regnamespace and relrowsecurity
   and relname in ('ligeirin_uso', 'ligeirin_denuncias')
union all
select 'políticas em ligeirin_uso (esperado 0)', count(*)::text from pg_policy
 where polrelid = 'public.ligeirin_uso'::regclass
union all
select 'privilégio direto do app em ligeirin_uso (esperado 0)', count(*)::text
  from (values ('anon'), ('authenticated')) r(papel),
       (values ('select'), ('insert'), ('update'), ('delete'), ('truncate')) p(priv)
 where has_table_privilege(r.papel, 'public.ligeirin_uso', p.priv)
union all
select 'escrita direta do app em ligeirin_denuncias (esperado 0)', count(*)::text
  from (values ('anon'), ('authenticated')) r(papel),
       (values ('insert'), ('update'), ('delete'), ('truncate')) p(priv)
 where has_table_privilege(r.papel, 'public.ligeirin_denuncias', p.priv)
union all
select 'RPCs do Ligeirin (esperado 7)', count(*)::text from pg_proc
 where pronamespace = 'public'::regnamespace
   and proname in ('ligeirin_consumir', 'comparar_apps', 'listar_abastecimentos',
                   'ligeirin_consentir', 'ligeirin_revogar_consentimento',
                   'ligeirin_tem_consentimento', 'ligeirin_denunciar')
union all
select 'RPCs que o entregador executa (esperado 7)', count(*)::text from pg_proc
 where pronamespace = 'public'::regnamespace
   and proname in ('ligeirin_consumir', 'comparar_apps', 'listar_abastecimentos',
                   'ligeirin_consentir', 'ligeirin_revogar_consentimento',
                   'ligeirin_tem_consentimento', 'ligeirin_denunciar')
   and has_function_privilege('authenticated', oid, 'execute')
union all
select 'funções do Ligeirin que o anônimo executa (esperado 0)', count(*)::text from pg_proc
 where pronamespace = 'public'::regnamespace
   and proname in ('ligeirin_consumir', 'comparar_apps', 'listar_abastecimentos',
                   'ligeirin_consentir', 'ligeirin_revogar_consentimento',
                   'ligeirin_tem_consentimento', 'ligeirin_denunciar',
                   'corre_dia_brasilia', 'corre_ligeirin_versao_vigente')
   and has_function_privilege('anon', oid, 'execute')
union all
select 'finalidade ligeirin_ia aceita (esperado 2)', count(*)::text from pg_constraint
 where conrelid in ('public.textos_consentimento'::regclass, 'public.consentimentos'::regclass)
   and contype = 'c' and pg_get_constraintdef(oid) like '%ligeirin_ia%'
   and conname like '%finalidade_check'
union all
select 'texto de consentimento de IA vigente (esperado 1)',
       coalesce((select versao from public.textos_consentimento
                  where finalidade = 'ligeirin_ia'
                  order by criado_em desc, versao desc limit 1), 'ausente')
union all
select 'texto da 3B vigente continua (esperado 3b-2026-11-17-provisorio ou o do jurídico)',
       coalesce((select versao from public.textos_consentimento
                  where finalidade = '3b_indenizacao'
                  order by criado_em desc, versao desc limit 1), 'ausente')
union all
select 'exclusão de conta apaga o Ligeirin (esperado true)',
       (pg_get_functiondef('public.corre_anonimizar_dados(uuid)'::regprocedure) like '%ligeirin_uso%'
    and pg_get_functiondef('public.corre_anonimizar_dados(uuid)'::regprocedure) like '%ligeirin_denuncias%'
    and pg_get_functiondef('public.corre_anonimizar_dados(uuid)'::regprocedure) like '%ligeirin_ia%'
    and pg_get_functiondef('public.corre_anonimizar_dados(uuid)'::regprocedure) like '%emergencia_eventos%')::text
union all
select 'aceites de IA vigentes (informativo)', count(*)::text
  from (select distinct on (usuario_id) acao, versao_texto
          from public.consentimentos
         where finalidade = 'ligeirin_ia'
         order by usuario_id, criado_em desc, id desc) c
 where c.acao = 'aceitou'
union all
select 'denúncias de resposta da IA nos últimos 7 dias (informativo)', count(*)::text
  from public.ligeirin_denuncias where criado_em > now() - interval '7 days';
