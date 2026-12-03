# Seção nova da política de privacidade: Seu Ligeirin

Para entrar em `soucorre.com.br/privacidade` antes do teste fechado. O texto segue o consentimento
`ligeirin_ia` v3 (`docs/backend/aplicar/15-consentimento-ligeirin-v3.sql`). Revisão do jurídico
pendente (ADR-0010 §9).

---

## Seu Ligeirin (assistente com inteligência artificial)

O Seu Ligeirin é opcional e só funciona depois que você toca em **Aceitar e ativar** no app.

**O que é enviado.** Para responder, o app envia à plataforma Archon, que opera o assistente para a
Trakto com modelos de IA da Anthropic, resumos em números das suas jornadas (quilômetros, tempo,
ganhos por app, gastos e abastecimentos com data, litros, preço e posto) e as mensagens que você
escreve no chat. Esses resumos vão sem seu nome, CPF, telefone, placa, fotos ou localização.

**Fotos.** Quando você pede para ler uma foto do painel, do cupom ou do comprovante de ganhos, a
imagem é enviada a um modelo de visão de IA da Anthropic, pela plataforma Archon, só para ler os
dados. O resultado volta como sugestão e só é salvo se você confirmar. A foto não fica guardada no
Archon.

**Para que usamos.** Só para responder às suas perguntas, narrar o resumo do dia e preencher as
sugestões das fotos. Não usamos esses dados para publicidade.

**Por quanto tempo.** A conversa e a memória do assistente ficam no Archon enquanto sua conta
existir. Ao revogar a autorização (tela do Seu Ligeirin, **Desligar o Seu Ligeirin**) o assistente
para de receber dados. Ao excluir sua conta, a conversa e a memória do assistente no Archon também
são apagadas.

**Respostas geradas por IA.** As respostas podem ter erros: confira antes de decidir. Você pode
denunciar qualquer resposta pelo app; a denúncia guarda o texto da resposta e o motivo para nossa
análise.

**Para onde vão os dados (operadores).**

| Operador | Papel | Domínio | Política de privacidade |
|---|---|---|---|
| Cloudflare | Hospeda o serviço da Trakto que confere seu login e repassa o pedido | — | https://www.cloudflare.com/privacypolicy/ |
| Archon (Almexa) | Opera o assistente para a Trakto e guarda a conversa e a memória | api.almexa.com.br | https://archon.almexa.com.br/privacy |
| Anthropic | Fornece os modelos de IA do chat e da leitura de fotos | api.anthropic.com | https://www.anthropic.com/legal/privacy |
