# ADR-0010 — Seu Ligeirin no Archon: o proxy envia os dados, voz em duas etapas

| | |
|---|---|
| **Status** | Proposto (27/11/2026). **Revê** a ADR-0005 D7/D8 e a linha "Não vê dado de saúde" da §6.4 |
| **Implementação** | Implementado na branch `feat/ligeirin` (30/11/2026), aguardando deploy. Archon na branch `feat/corre-ligeirin`. Nada commitado |
| **Data** | 2026-11-27 |
| **Fonte** | Leitura do Archon (`main`, PR #108 de 18/11) e da branch `codex/architecture-expansion-livekit` (`37937cc`, 17/11, só documentação) |

## 1. Contexto

A ADR-0005 decidiu que o Ligeirin roda no Archon (D3), que o app só fala com uma Edge Function
`ligeirin` (D7) e que as ferramentas do agente leem o Supabase com o **token do próprio
usuário** (D8). O cronograma (§6.8) põe o Ligeirin v1 na semana 23–29/11, com a versão de loja
congelada em 05/12.

Em 27/11 nada disso existe:

- o app não tem referência a `ligeirin` nem `archon`;
- não há Edge Function no repositório (a `excluir-conta` vive fora dele);
- das RPCs previstas, só existe `resumo_jornadas` (`partes/8-jornada.sql:201`); `comparar_apps`
  e `listar_abastecimentos` não existem;
- o app não tem leitor de QR nem voz (só `react-native-qrcode-svg`, que gera QR).

A leitura do Archon mostrou que a D8 **não funciona como foi escrita** (§3).

## 2. O que o Archon tem hoje (`main`, 18/11)

Caminhos relativos ao repositório do Archon.

| Necessidade do Ligeirin | Situação | Evidência |
|---|---|---|
| Tenant + profile com persona | ✅ | `POST /api/v1/tenants` (super admin), `POST /api/v1/profiles` ou JSON em `docs/profiles/tenants/<slug>/` + `cmd/seed-profiles`. Persona em `config.instructions`. Provedores: OpenAI, Gemini, Ollama, Anthropic, NVIDIA, DeepSeek (`internal/adapters/llm/providers.go:13-21`) |
| Chave de máquina para o proxy chamar o chat | ❌ | Service keys só aceitam `jobs_submit`, `jobs_read`, `service_key_admin` e prospecção (`internal/servicekey/types.go:14-27`). O turno exige `conversation_turn` (`internal/api/server.go:1054`) |
| Repassar o token do usuário a uma ferramenta | ❌ | Header da ferramenta HTTP é fixo na configuração (`internal/agents/http.go:42-63`); o corpo leva todo o input mesclado (`http.go:105-111`) |
| Chat | ✅ | Turno assíncrono: 202 + progresso por SSE |
| Leitura de foto (visão) | ❌ | `LLMRequest` é só texto (`internal/core/ports/llm.go:9-21`). Visão existe só no produto `licitacao` (`internal/products/licitacao/visao_openai.go`) |
| Transcrição da fala (STT) | ✅ | `POST /conversations/{id}/audio` → `transcription-executor` (OpenAI `whisper-1`). O evento de áudio **não leva contexto** (`internal/conversation/contracts/contracts.go:139-160`) |
| Voz do agente (TTS) | ❌ | "MVP: inbound transcription only" (`contracts.go:138`) |
| WhatsApp ida e volta | ✅ | Evolution e Meta Cloud. Filtro por plano só por lista fixa, checada na 1ª mensagem (`cmd/conversation-turn-executor/entry_conditions.go`) |
| Limite de custo | ⚠️ | Só por tenant/mês (`internal/core/billing/plans.go`). **Libera quando a checagem dá erro** (`handlers_billing.go:48-57`). Nada por usuário/dia |
| Validação da resposta | ⚠️ | `reply_guard` com regras fixas, sem regra de emoji. **O texto rejeitado ainda vaza** (§3, item 4) |
| Mensagens proativas / agendamento | ❌ | Não há agendador |
| Extras úteis | ✅ | RAG por tenant (pgvector), atendimento humano, memória longa (Neo4j, mascara CPF), InfinitePay, `cmd/eval-run`, roteamento de modelo com fallback |

**Implantação:** um servidor só, Docker Compose (API, worker, executores, NATS, Redis, Postgres,
Neo4j, MinIO), em `api.almexa.com.br`.

## 3. Por que a D8 não serve

1. **Sem como mandar o token.** O header da ferramenta HTTP é fixo; `Authorization: Bearer
   <token do usuário>` não tem onde entrar.
2. **O token ficaria gravado para sempre.** O que entra no turno é copiado para o input de cada
   ferramenta (`internal/core/service/planner_service.go:264-268`) e gravado sem máscara em
   `agent_trail.input` (`need_dispatch_service.go:184`). A tabela é append-only (UPDATE e DELETE
   revogados na migration `0025`), então um token vazado não sai mais. O mesmo input passa pelo
   Redis e pelos streams do NATS.
3. **Sem chave para o proxy.** Nenhum escopo de service key libera o turno de conversa.
4. **O filtro de resposta é contornável.** `completion_handler.go:130` troca `reply` pelo texto
   do guard, mas `:265` volta a extrair a resposta de `result.Output` bruto para o progresso
   final, e `:298` manda o output bruto na entrega. É o item **R1** da branch
   `codex/architecture-expansion-livekit` (`docs/architecture/runtime-reliability-plan.md`).

## 4. Decisões

| # | Decisão | Por quê |
|---|---|---|
| D1 | **O proxy envia os dados; o Archon não lê o Supabase na v1.** A Edge Function `ligeirin` valida o JWT, chama as RPCs **com o token do usuário** e manda ao Archon só o resultado (pacote de contexto, §5). O profile não tem ferramentas HTTP na v1. **Substitui a D8 da ADR-0005** | Nenhuma credencial chega ao Archon (§3, itens 1–2). A D5 da ADR-0005 continua: a conta é do banco, o LLM narra |
| D2 | **O escopo da §6.4 vira lista fechada no proxy.** O Ligeirin só vê o que está no pacote. O JWT com `escopo: ligeirin` e as políticas RESTRICTIVE ficam para quando o Archon precisar ler sozinho (D12) | É a separação técnica que o Léo pediu, sem schema novo agora |
| D3 | **Proxy → Archon com service key de escopo novo `conversation_turn`**, presa ao tenant da chave. Não guardar senha de usuário Archon nem usar o token de entrega | Credencial de máquina, revogável, sem poder de admin |
| D4 | **`user_id` do turno = `auth.uid()` do JWT validado**, nunca um valor vindo do app | O Archon confia no `user_id` do chamador, e a memória é presa a ele |
| D5 | **Só a resposta final validada chega ao app.** O proxy espera o fim do turno (sem repassar o texto parcial), revalida (sem emoji, sem exclamação em série, número sem fonte no pacote = bloqueia) e devolve. O app mostra "Ligeirin está pensando". **R1 entra no Archon antes de ligar o chat** | Fecha o §3, item 4, dos dois lados |
| D6 | **Nome fora do Archon.** O pacote não leva nome. A persona chama de "rapaz" ou usa o marcador `{nome}`, que o proxy troca pelo primeiro nome antes de devolver | O `agent_trail` fica só com UUID e números, sem identidade civil |
| D7 | **Foto lida pelo proxy, com a chave do Archon.** A rota `ligeirin-foto` monta o pedido de visão com resposta em JSON: painel (odômetro, nível do tanque), cupom (litros, valor, preço/litro, posto, CNPJ, data), comprovante (valor por app), e manda ao Archon em `POST /api/v1/conversation/vision`. O Archon usa a chave guardada no tenant `corre` (OpenAI, ou Anthropic traduzindo o pedido para `/v1/messages`) e não grava nada. A ADR-0005 D6 continua: volta como sugestão, o entregador confere, o app grava. **Revisto em 01/12:** antes o proxy chamava a OpenAI com chave própria | Uma chave de LLM só, guardada e trocada no front do Archon. A foto não passa pelo `agent_trail` |
| D8 | **QR da NFC-e sai da v1.** ⚠️ A conferir com cupons reais de Goiânia: o QR da NFC-e versão 2 (emissão online) traz a **chave de acesso** e o hash, **não o valor nem os litros**. A chave dá CNPJ, UF, ano/mês, série e número. Valor e litros exigem a foto ou a página de consulta da SEFAZ-GO (raspagem, frágil). O app também não tem leitor de QR | Corrige a "melhoria sugerida" da ADR-0005 §6.3. Na v1 a visão lê o CNPJ impresso. O QR volta depois, para deduplicar cupom pela chave |
| D9 | **Custo por usuário/dia no proxy.** RPC `ligeirin_consumir(_tipo)` (`security definer`), que incrementa e checa o limite num só passo, por `auth.uid()` e dia de Brasília. Não há grant direto na tabela. O plano do tenant no Archon é só o teto do mês | O Archon não limita por usuário e libera quando a checagem falha |
| D10 | **Voz em duas etapas.** **v1:** o Ligeirin fala com o TTS do aparelho (Android `TextToSpeech`, iOS `AVSpeechSynthesizer`) num módulo nativo pequeno, no padrão do `TripTracker`, sem dependência nova. **Depois de 15/12:** ElevenLabs no proxy, com cache das frases fixas (ADR-0005 §6.6); fala do entregador **parado**, apertando para falar: o app grava → proxy → Whisper → turno de **texto** com o pacote. Não usar `/conversations/{id}/audio`, porque esse evento não leva o pacote | Grátis, offline e sem SDK novo. A regra de segurança (moto andando = só fala) dispensa conversa ao vivo |
| D11 | **Mensagens proativas, lembretes, teto de 4 por dia e silêncio das 22h às 6h ficam no Supabase** (`pg_cron` + `ligeirin_mensagens`) + push. O Archon só redige a frase. Entram junto com o push | O Archon não tem agendador. As regras do Léo são determinísticas (ADR-0005 §6.4) |
| D12 | **WhatsApp depois de 15/12**, junto com o gateway do Corre Seguro. É o primeiro caso em que o Archon precisa ler dados sem o app no meio. Decidir então entre o JWT com escopo da §6.4 e uma Edge Function de ferramentas com segredo de serviço e lista fechada de RPCs | Não existe token do usuário numa mensagem de WhatsApp |
| D13 | **LiveKit (branch `codex/architecture-expansion-livekit`) fora do CORRE por enquanto.** Reavaliar quando: (a) o piloto do próprio Archon (V0–V6) existir; (b) R2 e R5 estiverem prontos; (c) houver dado de que o entregador usa voz e quer conversa contínua parado | §7 |
| D14 | **Sem o Archon, o app segue funcionando.** Falha ou timeout do proxy: o resumo do dia sai do banco, sem narração do LLM; o chat mostra "Ligeirin fora do ar agora" | O Archon roda num servidor só |

## 5. Pacote de contexto (o que vai ao Archon)

| Vai | Origem |
|---|---|
| Jornada aberta ou a última: km, tempo, apps marcados | `resumo_jornadas(_jornada_id)` |
| Hoje, últimos 7 e 30 dias: km, gasto, ganho por app, custo/km, ganho/km, ganho/hora | `resumo_jornadas(_inicio, _fim)` |
| Comparativo entre apps, **só com jornadas de app único** (ADR-0002 §6b) | **RPC nova** `comparar_apps(_inicio, _fim)` |
| Últimos 5 abastecimentos: data, litros, preço/litro, posto, `sem_cupom` | **RPC nova** `listar_abastecimentos(_limite)` |

**Não vai:** nome, CPF, telefone, e-mail, placa, foto, localização ou célula, contato de
emergência, dados da 3B, documentos da moto.

**LGPD:**
- O pacote fica no `agent_trail`, que é append-only. Sem nome (D6), o registro é pseudônimo:
  depois da exclusão da conta no Supabase, o UUID deixa de apontar para uma pessoa. **O jurídico
  precisa confirmar** que isso basta.
- A política de privacidade e o consentimento de IA (ADR-0003 D5) citam o Archon como operador.
- A exclusão de conta também apaga a conversa e a memória do usuário no Archon (§6).

## 6. O que fazer

Verificação de 30/11: `go build ./...` e `go test` dos pacotes tocados no Archon, `eval-run`
(21/21), `rodar.sh` (293 OK, 0 FALHA), `deno test` (43 ok), `tsc`, `eslint`, `jest` (181 ok) e
`compileDebugKotlin`. Nada rodou contra Archon, Supabase ou OpenAI reais, nem em aparelho.

### Archon (branch `feat/corre-ligeirin`)

- [x] **R1** da branch codex: uma `FinalReply` única depois do guard, de onde saem progresso,
      entrega e (no futuro) voz. Pré-requisito do chat
- [x] Escopo `conversation_turn` nas service keys (`internal/servicekey/types.go` e o handler de
      criação), preso ao tenant da chave. Só vale em 3 rotas: criar turno, `turn-results` e
      apagar usuário
- [x] Endpoint para a service key apagar conversa e memória por `user_id` (exclusão de conta):
      `DELETE /api/v1/conversation/users/{user_id}`. Neo4j e Redis testados só com dublês
- [ ] Tenant `corre`, plano e chave de LLM do tenant. Roteiro pronto em
      `docs/integrations/corre-ligeirin.md`, não executado (precisa do deploy)
- [x] Profile `seu-ligeirin` em `docs/profiles/tenants/corre/`: persona da ADR-0005 §6.4 em
      `config.instructions`, sem ferramentas (só `complete` e `ask_user`), leitura do grafo e
      captura de lead desligadas. Seed no servidor pendente, junto com o tenant
- [x] Confirmar que o `context` do turno chega ao prompt do planner
- [x] Conjunto de avaliação no `cmd/eval-run` com as regras do Léo (21 casos, respostas de
      referência). A avaliação com o modelo de verdade fica para 04–05/12
- [x] Levar os docs da branch codex para a `main`, com uma nota de que o CORRE não é o piloto da
      voz. Copiados na branch; chegam à `main` no merge

### Supabase (`docs/backend/partes/12-ligeirin.sql` + teste no stub)

- [x] `ligeirin_uso` + RPC `ligeirin_consumir(_tipo)` (D9): 30 turnos e 20 fotos por dia
- [x] RPCs `comparar_apps` e `listar_abastecimentos` (`security invoker`, RLS do dono)
- [x] Consentimento de IA versionado (finalidade `ligeirin_ia`, texto v1 provisório) e
      `ligeirin_denunciar` (denúncia de resposta, append-only)
- [x] Edge Function `ligeirin`: JWT → limite → pacote → Archon → espera o fim → revalida →
      troca `{nome}` → responde (`supabase/functions/ligeirin`, testes com rede falsa)
- [x] Edge Function `ligeirin-foto`: signed URL da foto → visão → JSON validado → sugestão
- [x] Exclusão pelo app apaga no Archon: Edge Function `ligeirin-excluir`, chamada antes da RPC
      `excluir_minha_conta`. Falha não trava a exclusão e fica no log com alerta
- [ ] `excluir-conta` (Lovable, exclusão pela web) passa a chamar o Archon. Patch pronto em
      `supabase/functions/README.md`, não aplicado

### App

- [x] Tela de chat do Ligeirin (texto), com "pensando" e "fora do ar"
- [x] Foto do painel, cupom e comprovante → preenche os campos como sugestão; o entregador confere
- [x] Resumo do dia narrado com o TTS do aparelho (módulo nativo, D10). Android compila; o Swift
      não foi compilado (falta build no Mac)
- [x] Regra de movimento: com velocidade do GPS acima de ~10 km/h, o Ligeirin não pede ação na
      tela. Sem GPS recente (fora da jornada) a digitação fica liberada
- [x] Cards de apresentação do Ligeirin (estrutura com imagens provisórias, ADR-0005 §6.6)
- [x] Aviso "gerado por IA" e botão de denúncia em cada resposta (política de conteúdo gerado
      por IA do Google Play)
- [ ] Teste em aparelho: teclado, SOS, voz pt-BR, regra de movimento com iFood/Uber abertos

### Depois de 15/12

- [ ] Push (FCM/APNs) + mensagens proativas e lembretes (D11)
- [ ] ElevenLabs com cache, e a fala do entregador apertando para falar (D10)
- [ ] QR da NFC-e para deduplicar cupom (D8)
- [ ] WhatsApp no Corre Seguro (D12)
- [x] Visão pela chave do Archon (D7, `POST /api/v1/conversation/vision`)
- [ ] RAG por tenant: perguntas frequentes sobre ASSEMAG, carteirinha, benefícios e direitos
- [ ] LiveKit, se as condições da D13 forem atendidas

## 7. Avaliação da branch `codex/architecture-expansion-livekit`

São 10 arquivos (~1000 linhas) de documentação, nada implementado. Voz por LiveKit
(WebRTC/SIP) → processo Node (STT, interrupção, TTS) → ponte Go → `conversation-turn-executor`,
em 11 etapas (V0–V10), mais 5 correções no motor (R1–R5). O próprio texto não estima prazo antes
do experimento V0.

**Entra agora:** o R1 (D5). Os princípios batem com as ADRs: tenant resolvido no backend,
segredo só no servidor, só fala validada vai ao ar, piloto só de consulta. Como o Ligeirin v1
só lê, o R4 (ledger de operações que alteram dados) não é necessário para o CORRE.

**Não entra agora:**

| Ponto | Por quê |
|---|---|
| Dados móveis | Áudio contínuo por WebRTC gasta dezenas de MB por hora de conversa aberta. O público é pré-pago (ADR-0002 L3) |
| Regra de segurança | Moto andando = o Ligeirin só fala (ADR-0005 §6.8). Conversa ao vivo com interrupção é o forte do LiveKit, e é o uso que o produto proíbe |
| Barulho | Capacete, vento e motor atrapalham a detecção de início e fim de fala |
| Login | O desenho supõe pessoa logada no Archon pelo navegador; o entregador é usuário do Supabase |
| App | SDK nativo novo e declaração de microfone nas duas lojas, contra o app leve |
| Telefone | O LiveKit só tem números dos EUA; número brasileiro exige provedor SIP |
| Prazo | V0–V10, mais R2 e R5, exigidos até para produção só de consulta |

## 8. Sequência até o congelamento (05/12)

| Quando | Entrega |
|---|---|
| 27–29/11 | Archon: R1, escopo da service key, tenant e profile. Supabase: parte 12 + teste no stub |
| 30/11–03/12 | Edge Functions `ligeirin` e `ligeirin-foto`. App: chat, sugestão das fotos, resumo narrado, regra de movimento, cards |
| 04–05/12 | Avaliação com as regras do Léo, ajuste da persona, teste em aparelho. **05/12: congela** |

**Risco:** a mesma semana de 30/11 tem push, área de parceiros, consentimento e analytics
(ADR-0005 §6.8), e o teste fechado da Play (`docs/loja/teste-fechado.md`) pede 2–3 versões em
14 dias. É uma pessoa só.

**Ordem de corte**, se não couber:
1. O chat livre vai para depois do lançamento; ficam a foto e o resumo narrado.
2. Se o Archon não estiver pronto: o resumo é narrado **sem LLM**, com a frase montada no app a
   partir do `resumo_jornadas` e lida pelo TTS do aparelho. O entregador ouve o dia do mesmo
   jeito.

## 9. Pendências

| Pendência | Quem |
|---|---|
| `agent_trail` append-only × exclusão de conta: o registro pseudônimo (D6) basta? Política de privacidade cita o Archon como operador | Jurídico |
| Limites por dia: **usados 30 turnos e 20 fotos** (`ligeirin_consumir`, parte 12). Mudar é trocar as constantes e reaplicar | Léo confirma |
| A persona usa o nome do entregador ou só "rapaz"? | Léo |
| ~~Onde fica o proxy~~ **Resolvido (01/12):** o Lovable recusa Edge Functions neste projeto. O código continua em `supabase/functions` (`ligeirin`, `ligeirin-foto`, `ligeirin-excluir`) e roda num Cloudflare Worker (`corre-ligeirin`, `supabase/worker`). A `excluir-conta` continua no Lovable | — |
| ~~Modelo e custo~~ **Resolvido (01/12):** chat e visão em `claude-haiku-5-5` (Anthropic, chave da Trakto copiada do tenant `inovalgpd`), `reasoning_effort: low` no chat. Validado em produção: 8/8 turnos aprovados pelo validador; painel, cupom e comprovante lidos certo em 2–4 s | — |
| Texto do consentimento `ligeirin_ia` **v2** (cita Archon e Anthropic, `docs/backend/aplicar/14-consentimento-ligeirin-v2.sql`, aplicado em 01/12) e política de privacidade com o mesmo operador | Jurídico |
| Conferir o conteúdo do QR da NFC-e em cupons reais de Goiânia (D8) | Diogo |
| Leitura de foto **desligada no app** (01/12) pela flag `LEITURA_FOTO_ATIVA` (`src/core/config/flags.ts`): o botão "Ler a foto" some das telas da jornada; chat e resumo narrado seguem ligados. Religar é `true` e build novo; a rota `ligeirin-foto` e a visão do Archon continuam no ar | Diogo |
| ~~Worker na conta pessoal~~ **Resolvido (02/12):** `corre-ligeirin` publicado na conta Cloudflare da Trakto em `https://ligeirin.soucorre.com.br` (Custom Domain), com service key nova `corre-ligeirin-proxy-cf-trakto-20261202-2225` (prefixo `ark_7e36a312`). `LIGEIRIN_URL` trocado. Worker da conta pessoal (`corre-ligeirin.diogosgn.workers.dev`) apagado em 02/12: builds anteriores a 1.1.1 de 02/12 ficam sem Ligeirin. Chave antiga `corre-ligeirin-proxy` (`ark_8156a88b`) revogada em 02/12 | — |

## 10. Consequências

**Positivas**
- Nenhuma credencial do Supabase chega ao Archon, e o `agent_trail` fica sem token e sem nome.
- O Ligeirin v1 não precisa de schema de escopo nem de política RESTRICTIVE.
- A voz v1 sai de graça, offline e sem SDK novo.
- Sem o Archon, o app continua mostrando e narrando o resumo.

**Negativas / custos**
- O LLM só sabe o que está no pacote: pergunta fora dele recebe "não sei" até virar ferramenta.
- Duas mudanças no Archon (R1 e o escopo da service key) entram no caminho crítico.
- A visão usa a chave do Archon, mas não entra no `agent_trail` nem no custo por turno do Archon.
- Quando o WhatsApp entrar (D12), o problema da leitura pelo Archon volta e precisa de decisão.
