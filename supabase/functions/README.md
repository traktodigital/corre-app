# Edge Functions do Seu Ligeirin

Proxy entre o app e o Archon (ADR-0010). Ficam neste repositório (ADR-0010 §9). O app não
compila, não linta e não testa esta pasta: ela está fora do `tsconfig.json`, do `.eslintrc.js`
e do `jest.config.js`. O código aqui é Deno e não usa dependência externa: Supabase, Archon e
OpenAI são chamados com `fetch`.

| Função | O que faz |
|---|---|
| `ligeirin` | Chat e resumo narrado. JWT → consentimento → `ligeirin_consumir('turno')` → pacote → turno no Archon → espera o fim → revalida → troca `{nome}` |
| `ligeirin-foto` | Leitura de painel, cupom e comprovante. JWT → caminho do dono → consentimento → signed URL de 60 s → `ligeirin_consumir('foto')` → modelo de visão → JSON validado |
| `ligeirin-excluir` | Exclusão de conta pelo app. JWT → `DELETE /api/v1/conversation/users/<uid>` no Archon (2 tentativas). O app chama **antes** da RPC `excluir_minha_conta`, porque depois dela o JWT não passa mais |
| `_shared/` | Código comum. `archon.ts` não importa nada, para poder ser copiado para a `excluir-conta` |

## Contrato com o app

`ligeirin` — `POST { "tipo": "chat", "mensagem": "1..500" }` ou `{ "tipo": "resumo" }`
→ `200 { "resposta", "turno_id" }` (`turno_id` = `turn_id` do Archon, o que `ligeirin_denunciar` grava).

`ligeirin-foto` — `POST { "tipo": "painel"|"cupom"|"comprovante", "caminho": "<uid>/..." }`
→ `200 { "sugestao": ... }`:

| tipo | sugestao |
|---|---|
| painel | `{ "odometro": int\|null, "nivel_tanque": 0..100\|null }` (mesma escala de `nivel_tanque_inicio`) |
| cupom | `{ "litros", "valor", "preco_litro", "posto", "cnpj" (14 dígitos, DV conferido), "data" ("AAAA-MM-DD", até hoje) }`, cada um ou `null` |
| comprovante | `{ "ganhos": [ { "app": <id de apps_entrega>, "valor" } ] }` |

`ligeirin-excluir` — `POST` (corpo ignorado; o uid vem só do JWT) → `200 { "conversas": n }`.
Erros: `401 sem_sessao`, `503 fora_do_ar` (Archon ou Supabase fora, configuração ausente). O app
segue com a exclusão da conta mesmo com erro aqui (prazo de 10 s no app).

Erros, sempre `{ "erro": codigo }`:

| HTTP | erro | Quando |
|---|---|---|
| 400 | `entrada_invalida` | Corpo fora do contrato; caminho que não começa com `<uid>/`, tem `..` ou não existe no bucket (405 para método diferente de POST, com o mesmo corpo) |
| 401 | `sem_sessao` | Sem `Authorization`, JWT inválido, expirado ou de conta banida |
| 403 | `sem_consentimento` | `ligeirin_tem_consentimento()` ≠ `true`. Checado **antes** de consumir a cota |
| 422 | `ilegivel` | Só na foto: o modelo disse que não dá para ler, recusou, o arquivo não é imagem (PDF/CSV só no comprovante) ou passa de 10 MB |
| 429 | `limite_diario` | `ligeirin_consumir` devolveu `false`. O 429 do Archon **não** vira isto |
| 503 | `fora_do_ar` | Archon ou visão fora, timeout, `failed`, prazo de 25 s, resposta reprovada pelo validador, Supabase fora, configuração ausente |

O orçamento total de cada chamada é 27 s (o app desiste aos 30 s). No chat, a espera do turno é
de 25 s contados do POST ao Archon: 1ª consulta 1,5 s depois do 202, depois a cada 1 s, cada
consulta com 5 s de timeout. Falha passageira na consulta (rede, 5xx) não encerra a espera; 401,
403 e 404 encerram e geram alerta.

## O que vai ao Archon (D1, D2, D4, D6)

`POST /api/v1/conversation/turns` com `profile_id: "seu-ligeirin"`, `user_id` = `auth.uid()` do
JWT (o corpo do app nunca é lido para isso), `conversation_id` = `ligeirin:<uid>` no chat e
`ligeirin-resumo:<uid>:<uuid novo>` no resumo, `message` (no resumo: `"resumo do dia"`) e
`context` = pacote versão 1 do README do profile no Archon
(`docs/profiles/tenants/corre/README.md`). Nada de `tenant_id`, `history`, `facts`, `metadata`.

O pacote é montado campo a campo (`_shared/context_package.ts`), nunca repassando a linha da RPC:
`resumo_jornadas` (jornada aberta ou a última, hoje, 7 e 30 dias), `comparar_apps` (30 dias, só
app único), `listar_abastecimentos(5)` e o nome de exibição dos apps. Não vai nome, CPF,
telefone, e-mail, placa, foto, localização/célula, CNPJ, odômetro nem id da jornada. A mensagem
do chat passa por uma máscara de CPF, CNPJ, telefone, e-mail e placa antes de sair.
`modo_serio` vai `true` quando a mensagem fala de acidente, assalto, saúde, cansaço ou dívida, ou
quando a jornada do dia fechou com lucro ≤ 0.

O primeiro nome é lido de `usuarios.nome` com o token do usuário e só entra na resposta que volta
ao app, no lugar de `{nome}`. Sem nome, o marcador sai da frase (ou vira "rapaz").

## Revalidação da resposta (D5)

`_shared/reply_validator.ts` reprova, e o app recebe `fora_do_ar`:

- vazia, acima de 1.000 caracteres, ou igual a uma frase pronta do `reply_guard` do Archon;
- emoji (inclui bandeiras) ou exclamação em série (`!!`, `! !`);
- marcador que não seja `{nome}` (`{cpf}`, `{`...);
- "querida", "querido", "moça", "meu bem";
- data (`30/11`) ou horário (`07:40`, `7h40`) que não esteja no pacote;
- qualquer outro número que não esteja no pacote, com leitura pt-BR (`1.742,30`, `12,5`) e en
  (`12.5`); `1.234` vale como 1234 ou 1,234. Valem números de chaves e textos do pacote
  (`7` de `ultimos_7_dias`, `63` de "T-63"), o valor absoluto (lucro negativo), e 192/193.
  Número que só veio da mensagem do entregador é reprovado.

## Segredos

As três rotas rodam num Cloudflare Worker só (`corre-ligeirin`, entrada `worker.ts`, config em
`supabase/worker/cloudflare.config.ts`). O Lovable não aceita Edge Functions neste projeto.

| Variável | Tipo | Valor |
|---|---|---|
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | texto | Vêm de `src/core/config/env.ts` no deploy |
| `ARCHON_URL` | texto | `https://api.almexa.com.br`, sem barra no fim. `http` só para `localhost` |
| `ARCHON_SERVICE_KEY` | segredo | `ark_...` da service key do tenant `corre`, escopo único `conversation_turn` (roteiro em `archon/docs/integrations/corre-ligeirin.md`) |
| `LIGEIRIN_VISAO_MODELO` | texto, opcional | Só vale se o tenant tiver chave OpenAI (padrão `gpt-4o`). Com chave Anthropic o Archon usa o modelo da config do tenant |

A chave de LLM **não** fica no Worker: fica só no Archon (LLM config do tenant `corre`; hoje
`anthropic` / `claude-haiku-5-5`). A `ligeirin-foto` lê a foto por `POST /api/v1/conversation/vision`, que usa
essa chave. Não há id de tenant nem de profile em variável: a service key já fixa o tenant, e o
profile é a constante `seu-ligeirin`. Sem `ARCHON_*` válidos a função responde `fora_do_ar` e
registra `config_ausente` com `alerta: true`.

## Deploy

Conta Cloudflare da Trakto. A pasta `supabase/worker` já está presa ao perfil `trakto` do `cf`
(`cf auth activate trakto supabase/worker`); confira com `cf auth whoami` antes de publicar.

```bash
cd supabase/worker
npm ci
npx cf deploy --secrets-file ~/.config/corre/ligeirin.secrets   # ARCHON_SERVICE_KEY=ark_..., fora do repo
```

O Worker responde só em `https://ligeirin.soucorre.com.br` (Custom Domain na zona
`soucorre.com.br`; `workersDev: false`, a conta não tem subdomínio `workers.dev`). Esse endereço
está em `LIGEIRIN_URL` no `src/core/config/env.ts` do app. O domínio fica ligado entre deploys;
só precisa ser refeito se o Worker for apagado (`PUT /accounts/{id}/workers/domains` com
`hostname`, `service: corre-ligeirin` e `zone_id`).

Pré-requisitos: parte 12 aplicada (`docs/backend/partes/12-ligeirin.sql`) e conferida com
`docs/backend/aplicar/12-conferencia-parte-12.sql`; no Archon, a API e o
`conversation-turn-executor` no ar, com tenant, profile e service
key criados. O gateway do Supabase continua exigindo JWT (`verify_jwt` padrão); a função valida de
novo em `/auth/v1/user`.

## Testes

Sem Deno instalado, pelo Docker, a partir da raiz do repositório:

```bash
docker run --rm -u "$(id -u):$(id -g)" -e DENO_DIR=/tmp/deno \
  -v "$PWD":/app -w /app/supabase/functions denoland/deno:latest deno test
docker run --rm -u "$(id -u):$(id -g)" -e DENO_DIR=/tmp/deno \
  -v "$PWD":/app -w /app/supabase/functions denoland/deno:latest \
  deno check ligeirin/index.ts ligeirin-foto/index.ts ligeirin-excluir/index.ts
```

Os testes não usam rede nem variável de ambiente: `fetch`, relógio e logger são falsos. Cobrem
cada código de erro do contrato, o caminho feliz das duas funções, o prazo de 25 s, o
reprocessamento pelo mesmo `turn_id`, o pacote sem campo fora da lista, o `uid` vindo só do JWT,
o validador, a troca de `{nome}`, o caminho da foto, o JSON da visão e a exclusão no Archon.

## Logs e alertas

Uma linha JSON por evento (`nivel`, `evento`, `funcao`, `req`). Nunca vão para o log: JWT, uid,
nome, mensagem, resposta, caminho da foto. Única exceção: `archon_exclusao_pendente` leva o
`usuario_id`, porque é o único jeito de repetir a exclusão no Archon à mão. Eventos com `"alerta": true` (chave do Archon ou da
OpenAI recusada, profile ausente, configuração ausente) precisam de um alerta configurado no
painel de logs do Supabase; hoje ninguém é avisado sozinho.

## Exclusão de conta: patch da `excluir-conta`

A `excluir-conta` vive no projeto do Lovable. Para ela apagar a conversa e a memória do usuário
no Archon (ADR-0010 §6):

1. Copie `supabase/functions/_shared/archon.ts` deste repositório para
   `supabase/functions/_shared/archon.ts` do projeto da `excluir-conta`. O arquivo não tem import.
2. No `index.ts` da `excluir-conta`, **depois** de anonimizar e banir o usuário (o Archon pede
   para bloquear antes, porque um turno em andamento pode recriar a memória):

```ts
import { apagarUsuarioNoArchon } from "../_shared/archon.ts";

// userId = o mesmo auth.uid() que já está sendo excluído
EdgeRuntime.waitUntil(
  apagarUsuarioNoArchon(userId).then((r) => {
    if (!r.ok) {
      console.error(JSON.stringify({
        nivel: "error", evento: "archon_exclusao_pendente", alerta: true,
        usuario_id: userId, codigo: r.codigo, tentar_de_novo: r.tentarDeNovo,
      }));
    }
  }),
);
```

`apagarUsuarioNoArchon` nunca lança: faz até 4 tentativas com espera crescente (ou o
`Retry-After` do Archon) e para logo em 400, 401 e 403. A resposta da `excluir-conta` não espera o
Archon. Se o log `archon_exclusao_pendente` aparecer, repita à mão (a rota é idempotente):

```bash
curl -sS -X DELETE "$ARCHON_URL/api/v1/conversation/users/<usuario_id>" \
  -H "Authorization: Bearer $ARCHON_SERVICE_KEY"
```

O botão "Excluir conta" do app não passa pela `excluir-conta`: ele chama `ligeirin-excluir`
(apaga no Archon) e depois a RPC `excluir_minha_conta` (`ProfileScreen.deleteAccount`). Se o
Archon falhar, a conta é excluída do mesmo jeito e fica o log `archon_exclusao_pendente` com
`alerta: true` e o `usuario_id`, para repetir com o `curl` acima. Não há fila persistente: se a
própria `ligeirin-excluir` não responder (rede do aparelho, função fora), nada fica registrado.
