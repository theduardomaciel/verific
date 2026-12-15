# Assinatura de certificados — como deixar tudo funcionando

Guia de **setup e de teste manual** do módulo de assinatura remota e do selo digital dos
certificados. Para entender _por que_ o código é assim, leia
[`certificates-signatures-implementation.md`](./certificates-signatures-implementation.md);
para o desenho original, [`plans/certificates-signatures.md`](./plans/certificates-signatures.md).

Nada aqui é obrigatório para o resto do app: sem configurar nada, o projeto sobe e funciona.
O que muda é **até onde a assinatura vai** — e a tabela abaixo diz onde cada peça para.

## 1. O mínimo para rodar

```bash
pnpm install
pnpm db:migrate      # cria signature_requests, signature_evidence, signature_handoffs e as colunas do selo
pnpm dev
```

`EMAIL_PROVIDER=console` (o padrão em dev) já basta para o convite sair: o e-mail não é
entregue, é **impresso no terminal** do servidor. É de lá que você copia o código de 6
dígitos. Rodar sem `SIGNATURE_TOKEN_SECRET` e sem `SIGNING_IDENTITY_P12` funciona: os links
são derivados de uma subchave de `BETTER_AUTH_SECRET` e o PDF sai sem selo.

## 2. Variáveis

| Variável                      | Padrão em dev                         | Em produção                   | O que para de funcionar sem ela                                                        |
| ----------------------------- | ------------------------------------- | ----------------------------- | -------------------------------------------------------------------------------------- |
| `SIGNATURE_TOKEN_SECRET`      | subchave HKDF de `BETTER_AUTH_SECRET` | **obrigatória**               | gerar ou validar link falha alto. Girar o segredo invalida **todos** os convites vivos |
| `SIGNATURE_REQUEST_TTL_DAYS`  | `7`                                   | `7`                           | nada quebra; muda só o prazo do convite                                                |
| `SIGNATURE_OTP_TTL_MINUTES`   | `10`                                  | `10`                          | nada quebra; muda a validade do código por e-mail                                      |
| `SIGNING_IDENTITY_P12`        | ausente                               | **obrigatória**               | em dev o PDF sai sem selo; em produção **a emissão falha**                             |
| `SIGNING_IDENTITY_PASSPHRASE` | vazio                                 | conforme o `.p12`             | não abre o `.p12`                                                                      |
| `SIGNING_IDENTITY_KIND`       | `self_issued`                         | `icp_brasil` se for A1 e-CNPJ | o selo continua válido, mas a verificação declara o perfil errado                      |
| `TIMESTAMP_AUTHORITY_URL`     | ausente                               | ACT de sua confiança          | o selo sai em **B-B** (sem hora provada por terceiro), com aviso registrado            |
| `CRON_SECRET`                 | ausente                               | **obrigatória**               | `/api/cron/sweep` recusa rodar: convites não expiram nem mandam lembrete               |

Todas opcionais na validação de import: nada disso impede o boot. O que é exigido em produção
é cobrado em runtime, com mensagem dizendo qual variável falta.

### 2.1 Como obter ou gerar cada valor

Os segredos são gerados aqui mesmo; os outros vêm de um painel ou de um arquivo que você já tem.

**`SIGNATURE_TOKEN_SECRET` — gerar.** Qualquer sequência de 32+ caracteres serve; o jeito curto
é `openssl rand -base64 48` (ou
`node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"`). Ele é a chave
HMAC de duas coisas: do token do link, um HMAC-SHA256 sobre `uuid:versão` (`tokens.ts`), e do
hash do código de 6 dígitos (`otp.ts`). Quem tem o segredo forja link e código; quem tem só o
banco não tem nenhum dos dois — por isso o código é guardado como HMAC e não como `sha256`
puro: 10⁶ possibilidades caem numa tabela em menos de um segundo.

Gire raramente: cada rotação invalida **todos** os convites vivos, porque o HMAC gravado no link
deixa de bater, e reenviar convite é a única saída. Em dev, sem esta variável, o app deriva uma
subchave de `BETTER_AUTH_SECRET`.

**`CRON_SECRET` — gerar.** `openssl rand -base64 32`. A Vercel manda o valor sozinha no header
`Authorization` das execuções agendadas; fora dela, quem chama precisa fazer o mesmo:

```bash
curl -X POST http://localhost:3000/api/cron/sweep -H "Authorization: Bearer $CRON_SECRET"
```

**`SIGNING_IDENTITY_P12` e companhia — obter ou gerar.**

- **ICP-Brasil A1 e-CNPJ (pago):** exporte pelo software que emitiu o certificado; a AC entrega
  um `.pfx`/`.p12` com senha. Essa senha é o `SIGNING_IDENTITY_PASSPHRASE` — se o arquivo sair
  sem senha, deixe a variável vazia.
- **Autoemitida (grátis):** a receita com `openssl` está na seção 3.

Os dois entram como base64 de **uma linha só**:

```bash
base64 -w0 selo.p12              # Linux e Git Bash
base64 -i selo.p12 | tr -d '\n'  # macOS
```

Antes de colar, confira o que você tem — serve para escolher o `KIND` e para não descobrir uma
identidade vencida depois do deploy:

```bash
openssl pkcs12 -in selo.p12 -nokeys -passin pass:"$SENHA" \
  | openssl x509 -noout -subject -issuer -dates
```

`issuer` de uma AC de verdade → `SIGNING_IDENTITY_KIND=icp_brasil`. `issuer` igual ao `subject`
(`CN=...`, assinado por si mesmo) → `self_issued`, e aí a verificação pública diz com todas as
letras que a identidade é autoemitida. Repare no `notAfter`: identidade vencida continua
assinando, mas o leitor do PDF passa a acusar certificado expirado.

**`TIMESTAMP_AUTHORITY_URL` — obter.** É a URL de uma ACT RFC 3161: a do provedor de confiança
da instituição ou uma pública, como `https://freetsa.org/tsr`. Dá para testar antes de
configurar:

```bash
printf 'ok\n' > data.txt
openssl ts -query -data data.txt -sha256 -no_nonce -out req.tsq
curl -sS -H "Content-Type: application/timestamp-query" \
  --data-binary @req.tsq https://freetsa.org/tsr -o resp.tsr
openssl ts -reply -in resp.tsr -text | head -5
```

`Status: Granted.` na resposta quer dizer que serve. A consulta usa um arquivo de verdade, e não
`<(echo ...)`, porque no Git Bash do Windows o `openssl` não consegue abrir o descritor de
processo. ACT fora do ar não bloqueia emissão: o selo cai para **B-B** e o motivo fica em
`seal_warnings`.

**`EMAIL_PROVIDER` / `EMAIL_FROM` e credenciais — obter.** O código de 6 dígitos sai por envio
imediato (não passa pela fila que espera o cron), então o provedor precisa responder na hora:

- **Resend:** crie a API key no painel e verifique o domínio de `EMAIL_FROM` (SPF e DKIM) →
  `RESEND_API_KEY`.
- **SES:** usuário IAM com `ses:SendEmail` (API SESv2) → `AWS_ACCESS_KEY_ID`,
  `AWS_SECRET_ACCESS_KEY` e `SES_REGION` da região do recurso. Conta em **sandbox** entrega
  apenas para endereços verificados — peça acesso de produção antes de convidar signatários.

`EMAIL_FROM` tem de ser de um domínio verificado no provedor escolhido, no formato
`Verific <nao-responder@seudominio>`. `console` imprime no terminal e não entrega nada: o
signatário fica sem o código e o código fica no log do servidor.

**`UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` — obter (opcional).** Console da Upstash
→ seu Redis → aba **REST API**. Sem as duas o limitador do fluxo público fica desligado
(fail-open) e estas proteções não existem:

| Etapa                 | Balde                                               |
| --------------------- | --------------------------------------------------- |
| Abrir o link          | 60/min por IP                                       |
| Pedir código          | 5/10 min por convite e 10/10 min por IP             |
| Conferir código       | 10/15 min por convite, além do teto de 5 tentativas |
| Passar para o celular | 10/5 min por convite                                |
| Gravar a assinatura   | 5/h por convite                                     |
| Criar convites        | 120/h por evento                                    |

`NEXT_PUBLIC_APP_URL` é a origem que o e-mail do convite imprime; como toda variável
`NEXT_PUBLIC_*`, ela entra no bundle **no build**, não no runtime.

`EMAIL_*` e `UPSTASH_*` são do app inteiro, não só deste módulo: elas aparecem aqui porque o
código do convite sai por e-mail e porque `/assinar` é superfície não autenticada.

## 3. Identidade do selo (só para ver o PDF selado em dev)

Um `.p12` autoemitido serve para desenvolvimento: a assinatura é criptograficamente real
(detectar alteração funciona), mas o leitor mostra "identidade desconhecida" até alguém
importar o certificado publicado em `/api/signing-certificate`.

```bash
openssl req -x509 -newkey rsa:2048 -nodes -days 1095 -keyout selo.key -out selo.crt -subj "/CN=Verific Certificados/C=BR"
openssl pkcs12 -export -out selo.p12 -inkey selo.key -in selo.crt -passout pass:
base64 -w0 selo.p12   # cole em SIGNING_IDENTITY_P12
```

```
SIGNING_IDENTITY_P12=<base64 do p12>
# SIGNING_IDENTITY_PASSPHRASE=      # vazio para o p12 acima
# SIGNING_IDENTITY_KIND=self_issued
```

Rode isso **fora do repositório** (por exemplo em `/tmp`): o `.gitignore` já cobre `*.p12`,
`*.key` e `*.crt`, mas um `.p12` na raiz do projeto é uma chave privada a um `git add -A` de
distância de virar histórico público.

No Git Bash do Windows, prefixe os comandos `openssl` com `MSYS_NO_PATHCONV=1`: sem isso o
`-subj "/CN=..."` é reescrito como caminho do sistema e o `openssl` recusa.

Depois de configurar, **reemita ou regere o PDF**: o selo é aplicado na renderização, e
certificado já renderizado continua com `sealed_at` nulo até ser gerado de novo.

## 4. Onde clicar

**Organizador**

1. Dashboard → Configurações → Certificados → seção **Assinaturas** → escolha a coleta:
    - `Sem coleta` — só a biblioteca de PNGs do painel;
    - `Coletar assinaturas, sem travar a emissão` (padrão) — convites saem, emissão não espera;
    - `Exigir todas as assinaturas para emitir` — a emissão fica bloqueada enquanto houver
      convite vivo sem assinar.
2. Dashboard → Certificados → **Assinaturas** → `Convidar signatário` (nome, e-mail, cargo,
   função e CPF opcional). Cada linha tem copiar link, reenviar, lembrar e cancelar.
3. Editor de modelos → clique numa assinatura da biblioteca para inserir o bloco `signature`.
   Só esse bloco imprime "assinado eletronicamente" para assinatura coletada por link.
   Nos modelos de certificado do tipo **assinatura**, o card "Legenda abaixo da assinatura"
   liga nome, cargo, data e a linha de evidência. Os quatro vêm desligados: em certificado
   com arte, o traço basta, e quem decide imprimir texto sobre o desenho é o organizador.
4. Configurações → Certificados → **Registro de assinaturas no PDF** — a segunda página,
   que só existe quando há assinatura coletada. Nome, cargo, método, instantes e a cabeça
   da trilha entram sempre; e-mail, CPF e IP ficam desligados por padrão, porque o arquivo
   circula. Desligar a chave "Incluir página de registro" volta o PDF a uma página só.

**Signatário** (sem conta)

- `/assinar/<token>` — identidade → código por e-mail → desenhar, digitar o nome ou enviar
  uma imagem.
- O QR na mesma tela transfere a sessão para o celular (`/assinar/h/<código>`): 120 s, uso
  único, e o celular ainda precisa do próprio código.
- `/validar/<código>` — página pública: status, dados do snapshot, hash e selo.

## 5. O código de 6 dígitos em dev

Com `EMAIL_PROVIDER=console`, o terminal do `pnpm dev` mostra:

```
[email:console] to=ana@ufal.br from=Verific <...> subject=Seu código para assinar...
Seu código de confirmação é 042317. Ele vale por 10 minutos.
```

O HTML completo também fica em `apps/web/.email-previews/` (gitignored). Para ver os
templates renderizados sem disparar fluxo: `pnpm --filter @verific/api email:dev`
(`http://localhost:3001`). A página **Dashboard → E-mails** mostra o status de cada envio,
inclusive os que falharam.

## 6. Testar o QR no celular

O celular precisa alcançar a máquina: use o IP da rede (`http://192.168.x.x:3000`), não
`localhost`. O Next bloqueia origem de dev desconhecida, então adicione o IP em
`apps/web/next.config.ts` (o `next dev` costuma sugerir isso sozinho ao abrir a página pelo
IP):

```ts
allowedDevOrigins: ["192.168.0.3"],
```

Sem isso a página até carrega, mas os assets de dev e o polling do QR quebram.

## 7. Expiração e lembretes

A varredura roda no cron (`/api/cron/sweep`), não em background no dev server. Para
disparar na mão:

```bash
curl -X POST http://localhost:3000/api/cron/sweep -H "Authorization: Bearer $CRON_SECRET"
# {"expired":0,"reminded":1,"settled":0,...}
```

Ela expira convites vencidos e manda lembrete para quem vence nas próximas 48 h (uma vez por
convite e versão do token).

## 8. Conferir o selo

1. Baixe o PDF do certificado e compare o SHA-256 com o que aparece em `/validar/<código>`.
2. Abra no Adobe Acrobat → painel de assinaturas. O `/SubFilter` esperado é
   `ETSI.CAdES.detached` (PAdES).
3. Para conferir sem leitor, extraia o `ByteRange` + o PKCS#7 do PDF e rode
   `openssl cms -verify -binary -inform DER -in sig.der -content content.bin -noverify`:
   `CMS Verification successful` significa que os bytes cobertos estão assinados pela chave
   do `.p12`; alterar um único byte derruba a verificação.
4. Se o leitor disser "identidade desconhecida", é o caso do selo autoemitido: importe
   `http://localhost:3000/api/signing-certificate` e o nome do emissor aparece.

## 9. Quando algo não funciona

| Sintoma                                                 | Causa provável                                                                                          |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Convite não chega                                       | `EMAIL_PROVIDER=console` → olhe o terminal; ou veja a linha em Dashboard → E-mails                      |
| "Este link não abre"                                    | token de versão anterior (reenviar invalida o antigo), convite expirado ou cancelado                    |
| "Código inválido"                                       | expirou (10 min), tentativas esgotadas, ou outro código foi pedido depois (o novo substitui o anterior) |
| "Confirme o código enviado por e-mail antes de assinar" | a confirmação vence em 30 min, ou foi desarmada por uma reivindicação no celular                        |
| "Este link foi aberto em outro aparelho"                | a impressão digital (IP + User-Agent) mudou entre confirmar e enviar: confirme de novo                  |
| "Faltam N assinaturas para emitir"                      | coleta no modo `required` com convite vivo sem assinar                                                  |
| `/validar` diz "sem selo digital"                       | o PDF foi renderizado num ambiente sem `SIGNING_IDENTITY_P12`                                           |
| Verificação pública quebrada                            | `SIGNATURE_TOKEN_SECRET`/`P12` ausentes **em produção** — erro proposital                               |
| Aba do computador ainda pede código depois do QR        | esperado até o polling (2 s) marcar a sessão como transferida                                           |

## 10. Testes automatizados

| Arquivo                                                              | Cobre                                                       |
| -------------------------------------------------------------------- | ----------------------------------------------------------- |
| `packages/api/signatures/tokens.test.ts`                             | derivação do link, versão, máscaras de CPF/e-mail           |
| `packages/api/signatures/otp.test.ts`                                | código aleatório, HMAC, janela, tentativas                  |
| `packages/api/signatures/evidence.test.ts`                           | encadeamento do dossiê e detecção de edição                 |
| `packages/api/certificates/signature-gate.test.ts`                   | portão de emissão nos três modos de `signaturePolicy`       |
| `packages/api/notifications/service.test.ts`                         | `sendNotificationNow`, `payloadMode: "supplied"`, `skipped` |
| `apps/web/components/certificates/signature-request-dialog.test.tsx` | CPF mascarado e validação no convite                        |
| `apps/web/app/assinar/[token]/content.test.tsx`                      | atalho do celular: um só, e nenhum quando não serve         |
| `apps/web/app/api/cron/sweep/route.test.ts`                          | ordem da varredura e autenticação do cron                   |

```bash
pnpm --filter @verific/api test
pnpm --filter web test
```

O selo **não** tem teste automatizado de propósito: gerar um `.p12` depende do `openssl` do
ambiente, então o teste mediria o `openssl` e não o nosso código. A conferência é a da seção 8.
