-- Consentimento ligeirin_ia v3 (01/12/2026): o texto passa a dizer para onde vai cada dado,
-- com o domínio e a política de privacidade de cada operador (Cloudflare, Archon/Almexa,
-- Anthropic) e o link da política do Sou Corre. O app abre os links https do texto.
-- A vigente é a mais recente: quem aceitou uma versão anterior aceita de novo.
begin;

insert into public.textos_consentimento (finalidade, versao, texto) values (
  'ligeirin_ia', '3',
  'Ao tocar em Aceitar e ativar, você autoriza a Trakto Soluções Tecnológicas Ltda. (Trakto Digital), '
  || 'pelo app CORRE, a usar o Seu Ligeirin, um assistente de inteligência artificial (IA).'
  || chr(10) || chr(10)
  || 'O que é enviado: resumos em números das suas jornadas (quilômetros, tempo, ganhos por app, gastos e '
  || 'abastecimentos com data, litros, preço e posto) e as mensagens que você escrever no chat. Esses '
  || 'resumos vão sem seu nome, CPF, telefone, placa, fotos ou localização. Não escreva no chat dados '
  || 'pessoais, como CPF ou endereço. Quando você pedir para ler uma foto (painel, cupom ou comprovante), '
  || 'a imagem é enviada só para ler os dados, e o resultado volta como sugestão para você conferir antes '
  || 'de salvar.'
  || chr(10) || chr(10)
  || 'Para onde vai:' || chr(10)
  || '1. Serviço da Trakto hospedado na Cloudflare, que confere seu login e repassa o pedido. '
  || 'Privacidade: https://www.cloudflare.com/privacypolicy/' || chr(10)
  || '2. Plataforma Archon, da Almexa, que opera o assistente para a Trakto (api.almexa.com.br). '
  || 'Privacidade: https://archon.almexa.com.br/privacy' || chr(10)
  || '3. Anthropic, que fornece os modelos de IA do chat e da leitura de fotos (api.anthropic.com). '
  || 'Privacidade: https://www.anthropic.com/legal/privacy'
  || chr(10) || chr(10)
  || 'As respostas são geradas por IA e podem ter erros: confira antes de decidir. Você pode denunciar '
  || 'qualquer resposta pelo app e revogar esta autorização quando quiser na tela do Seu Ligeirin, em '
  || 'Desligar o Seu Ligeirin. Ao excluir sua conta, a conversa e a memória do assistente no Archon também '
  || 'são apagadas.'
  || chr(10) || chr(10)
  || 'Política de privacidade do Sou Corre: https://soucorre.com.br/privacidade'
) on conflict (finalidade, versao) do nothing;

select public.corre_ligeirin_versao_vigente() as vigente_esperado_3;

commit;
