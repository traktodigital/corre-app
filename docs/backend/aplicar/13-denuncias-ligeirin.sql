select to_char(d.criado_em at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') as denunciada_em,
       d.turno_id,
       d.motivo,
       d.resposta
  from public.ligeirin_denuncias d
 where d.criado_em >= now() - interval '30 days'
 order by d.criado_em desc;
