# Política de privacidade do Sou Corre (texto para `soucorre.com.br/privacidade`)

Revisão de 01/12/2026: cobre jornadas, abastecimentos, GPS, SOS, Corre Seguro/3B e o Seu Ligeirin,
que a versão de 14/10 não citava (ela dizia "não coletamos localização nem dados de saúde").
Fonte dos fatos: `docs/backend/partes/8-jornada.sql`, `10-emergencia.sql`, `11-rota-3b.sql`,
`12-ligeirin.sql` e os consentimentos `3b_indenizacao` e `ligeirin_ia` v3. Revisão do jurídico
pendente (ADR-0010 §9).

---

POLÍTICA DE PRIVACIDADE DO SOU CORRE

Última atualização: 1 de dezembro de 2026

1. QUEM SOMOS

O Sou Corre é um aplicativo para entregadores (motoboys, ciclistas e motoristas de aplicativo) que
oferece carteirinha digital de associado, clube de descontos com parceiros, filiação à associação
ASSEMAG, controle das jornadas de trabalho, botão de emergência (SOS) e o assistente Seu Ligeirin.

Controlador dos dados: TRAKTO SOLUÇÕES TECNOLÓGICAS LTDA, CNPJ 65.321.996/0001-82, Rua 92-B, nº 85,
Casa 4, Quadra F-14, Lote 07, Setor Sul, Goiânia/GO, CEP 74.083-210. Encarregado de dados (DPO):
Trakto Digital, e-mail comercial@traktodigital.com.br.

2. DADOS QUE COLETAMOS

- Cadastro: nome, e-mail, senha (guardada criptografada), telefone, cidade e tipo de veículo.
- Filiação à associação: CPF, placa do veículo, UF e aceite do estatuto.
- Foto de perfil, se você enviar.
- Uso do clube: ofertas resgatadas, códigos gerados, data e parceiro onde o desconto foi usado.
- Carteirinha: número de associado e códigos temporários de QR code (expiram em poucos minutos).
- Jornadas (aba Entregas, se você usar): início e fim, quilômetros rodados, o trajeto registrado
  pelo GPS do celular enquanto a jornada está aberta (com aviso fixo na notificação), uma região
  aproximada de cerca de 1 km, fotos do painel (odômetro e nível do tanque) e quanto você ganhou em
  cada app de entrega, com os comprovantes que você enviar.
- Abastecimentos: data, litros, valor, posto, CNPJ do posto, região aproximada e as fotos do cupom,
  do odômetro e do marcador que você enviar.
- Emergência (botão SOS): o contato de emergência que você cadastrar (nome e telefone de outra
  pessoa) e, quando você aciona o SOS, o que foi feito (ligou para o 192 ou o 193, avisou o contato) e
  a sua localização naquele momento.
- Corre Seguro, só se você aceitar: informações do acidente (data, se estava trabalhando, se teve
  lesão e o app usado). A informação sobre lesão é dado de saúde.
- Seu Ligeirin, só se você aceitar: as mensagens que você escreve no chat, as denúncias de respostas
  e a contagem de uso por dia.

Não coletamos contatos da sua agenda nem dados de pagamento. Fora da jornada aberta e do SOS, o app
não usa a sua localização. Não exibimos anúncios.

3. PARA QUE USAMOS

- Criar e manter a conta e o login.
- Analisar e aprovar o pedido de filiação (feito pela diretoria da associação).
- Emitir a carteirinha digital e permitir que terceiros confirmem que ela é válida pelo QR code.
- Gerar e validar códigos de desconto com os parceiros e calcular a sua economia.
- Calcular quilômetros, gastos, ganhos e lucro das suas jornadas e mostrar o seu histórico.
- Gerar estatísticas agregadas por região aproximada, sem identificar você.
- No SOS, ajudar você a ligar para o 192 ou o 193 e avisar o seu contato de emergência.
- No Corre Seguro, encaminhar o seu caso à 3B Indenizações, se você pedir.
- No Seu Ligeirin, responder às suas perguntas, narrar o resumo do dia e ler as fotos que você pedir.
- Prevenir fraudes e abusos (ex.: limite de resgates e de uso do assistente).

Base legal (LGPD): execução de contrato, legítimo interesse, cumprimento de obrigação legal,
proteção da vida (SOS) e consentimento (Corre Seguro, dado de saúde e Seu Ligeirin), que você pode
revogar no app a qualquer momento.

4. COM QUEM COMPARTILHAMOS

- Associação ASSEMAG: dados do pedido de filiação e status de associado.
- Parceiros do clube: apenas o código de resgate e a validação do desconto; o parceiro não recebe
  CPF, telefone ou e-mail.
- Quem escaneia o QR code da carteirinha vê apenas se ela é válida e os dados básicos da carteirinha.
- 3B Indenizações, só se você aceitar no Corre Seguro: nome, telefone, e-mail, CPF (se você marcar)
  e as informações do acidente, para analisar gratuitamente os seus direitos e falar com você. Uma vez
  por mês informamos à 3B que você usou o canal.
- Seu Ligeirin, só se você aceitar:
  - Cloudflare, que hospeda o serviço da Trakto que confere o seu login e repassa o pedido.
    Privacidade: https://www.cloudflare.com/privacypolicy/
  - Archon (Almexa), que opera o assistente para a Trakto e guarda a conversa e a memória
    (api.almexa.com.br). Privacidade: https://archon.almexa.com.br/privacy
  - Anthropic, que fornece os modelos de IA do chat e da leitura de fotos (api.anthropic.com).
    Privacidade: https://www.anthropic.com/legal/privacy
  O assistente recebe resumos em números das jornadas e as mensagens do chat, sem nome, CPF,
  telefone, placa ou localização. Fotos só quando você pede a leitura.
- Provedor de infraestrutura: Supabase (banco de dados, arquivos e autenticação), com dados
  criptografados em trânsito (HTTPS).

Não vendemos dados pessoais.

5. POR QUANTO TEMPO GUARDAMOS

Enquanto a conta existir. Na exclusão da conta, apagamos as jornadas, os ganhos, os abastecimentos,
o contato e os eventos de emergência, os consentimentos e os dados do Seu Ligeirin, inclusive a
conversa e a memória no Archon. Os dados pessoais do cadastro são apagados e o histórico de resgates
é mantido de forma anonimizada (sem nome, CPF, e-mail ou telefone) por até 5 anos, para fins fiscais
e de auditoria com os parceiros.

6. SEU LIGEIRIN (ASSISTENTE COM INTELIGÊNCIA ARTIFICIAL)

(manter a seção já adicionada na prévia de 01/12: `docs/loja/politica-privacidade-ligeirin.md`)

7. SEUS DIREITOS (LGPD, ART. 18)

(sem mudança)

8. SEGURANÇA

(sem mudança)

9. CRIANÇAS

(sem mudança)

10. ALTERAÇÕES

(sem mudança)
