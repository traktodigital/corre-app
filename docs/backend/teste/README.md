# Teste das travas de segurança (local)

Prova que `../seguranca-fase1.sql` bloqueia os ataques mesmo com as políticas
atuais **abertas** (pior caso). Roda num Postgres descartável, nunca em produção.

```sh
# Postgres local descartável (porta 54329)
initdb -D /tmp/corre-pg -U postgres -A trust
pg_ctl -D /tmp/corre-pg -o "-k '' -c listen_addresses=localhost -p 54329" start
createdb -h localhost -p 54329 -U postgres corre

psql -h localhost -p 54329 -U postgres -d corre -f 1-stub-supabase.sql
psql -h localhost -p 54329 -U postgres -d corre -f ../seguranca-fase1.sql
psql -h localhost -p 54329 -U authenticator -d corre -f 2-ataques.sql
psql -h localhost -p 54329 -U postgres -d corre -f 3-backend.sql
psql -h localhost -p 54329 -U postgres -d corre -f 4-excluir-minha-conta.sql
psql -h localhost -p 54329 -U postgres -d corre -f ../partes/8-jornada.sql
psql -h localhost -p 54329 -U authenticator -d corre -f 5-jornada.sql
psql -h localhost -p 54329 -U postgres -d corre -f ../partes/10-emergencia.sql
psql -h localhost -p 54329 -U authenticator -d corre -f 7-emergencia.sql
psql -h localhost -p 54329 -U postgres -d corre -f ../partes/11-rota-3b.sql
psql -h localhost -p 54329 -U authenticator -d corre -f 8-rota-3b.sql
psql -h localhost -p 54329 -U postgres -d corre -f ../partes/12-ligeirin.sql
psql -h localhost -p 54329 -U authenticator -d corre -f 9-ligeirin.sql
```

`5-jornada.sql` (43 checagens): jornada nasce do dono e com horário do servidor,
uma aberta por vez, app marcado na abertura sem valor (valor + comprovante no
encerramento), ganho por app (duplicado, inexistente, absurdo), combustível e
CNPJ inválidos, abastecimento com preço/litro e `sem_cupom` calculados pelo
banco, encerrar/reabrir, suspeita por velocidade impossível,
resumo (km, ganho, gasto, lucro, custo/km, por app), isolamento entre usuários,
anônimo bloqueado e exclusão de conta apagando tudo.

Toda linha deve começar com `OK`. Qualquer `FALHA` é brecha.

Atalho (mesmo comando do CI, `.github/workflows/ci.yml`), com o banco `corre` vazio:

```sh
PGHOST=localhost PGPORT=54329 PGDATABASE=corre ./rodar.sh   # espera 293 OK, 0 FALHA
```

`9-ligeirin.sql` (89 checagens, parte 12, ADR-0010): limite diário por usuário (o 31º turno
e a 21ª foto recusados, contadores separados, virada do dia de Brasília às 03:00 UTC,
independente do fuso da sessão), `ligeirin_uso` sem grant direto e sem política,
`comparar_apps` só com jornadas de app único (multi-app e app sem valor ficam fora, dia de
Brasília nas bordas), `listar_abastecimentos` sem foto/célula/CNPJ/odômetro no pacote,
consentimento de IA (dar, revogar, checar, versão inexistente ou antiga recusada, texto novo
pede novo aceite), denúncia de resposta da IA (tamanhos, append-only, só pela RPC, sem
duplicar o turno, teto de 30 por dia), isolamento entre usuários, anônimo bloqueado e exclusão
de conta apagando tudo do Ligeirin (a prova do consentimento da 3B fica).

`6-escala.sql` (9 checagens, parte 9): índices, job que expira código vencido e limpa
token órfão, número da carteirinha pelo contador (inclusive depois de número criado pelo
painel web), um pedido de filiação pendente por pessoa e limite de validação somado por
parceiro.

Cobertura (69 ataques + 7 checagens de backend): entregador se promover a
admin, validar o próprio resgate, forjar código/valor/horário, apagar resgate,
ler dados de outro, resgatar em nome de outro, toque duplo gerando 2 códigos,
rate limit de geração, se filiar/reativar sozinho; admin de associação vendo
outra associação; parceiro validando por UPDATE direto, como outro parceiro,
código vencido ou já usado, força bruta com bloqueio progressivo; tarifa do
plano do parceiro gravada na validação; estorno com motivo, uma vez, só do
próprio parceiro; fatura sem estornados; anonimização na exclusão de conta;
migration fechando códigos vencidos e trocando o UNIQUE global do código.

Depois de aplicar em staging, repita os ataques de verdade pelo app/API com
dois entregadores de teste.
