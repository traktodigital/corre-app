-- Consentimento ligeirin_ia v2 (01/12/2026): o Seu Ligeirin passou a usar modelos da
-- Anthropic no chat e na leitura de foto (ADR-0010 D7). Muda só o fornecedor citado.
-- A vigente é a mais recente (corre_ligeirin_versao_vigente): quem aceitou a v1 vê o
-- texto novo e aceita de novo antes de usar o assistente.
begin;

insert into public.textos_consentimento (finalidade, versao, texto) values (
  'ligeirin_ia', '2',
  'Ao tocar em Aceitar e ativar, você autoriza a Trakto Digital, pelo app CORRE, a usar o Seu Ligeirin, '
  || 'um assistente de inteligência artificial (IA). Para responder, o app envia à plataforma Archon, '
  || 'que opera o assistente para a Trakto com modelos de IA da Anthropic, resumos em números das suas jornadas: quilômetros, tempo, '
  || 'ganhos por app, gastos e abastecimentos (data, litros, preço e posto), além das mensagens que '
  || 'você escrever no chat. Esses resumos vão sem seu nome, CPF, telefone, placa, fotos ou localização. '
  || 'Não escreva no chat dados pessoais, como CPF ou endereço. '
  || 'Quando você pedir para ler uma foto (painel, cupom ou comprovante), a imagem é enviada a um modelo '
  || 'de visão de IA da Anthropic, pela plataforma Archon, só para ler os dados, e o resultado volta como sugestão para você conferir antes '
  || 'de salvar. As respostas são geradas por IA e podem ter erros: confira antes de decidir. '
  || 'Você pode denunciar qualquer resposta pelo app e revogar esta autorização quando quiser na tela do '
  || 'Seu Ligeirin, em Desligar o Seu Ligeirin. Ao excluir sua conta, a conversa e a memória do assistente '
  || 'no Archon também são apagadas.'
) on conflict (finalidade, versao) do nothing;

select public.corre_ligeirin_versao_vigente() as vigente_esperado_2;

commit;
