# Certificados — como deixar o módulo configurado

Guia de **setup** do módulo de certificados: o que precisa estar pronto fora do app
(banco, ambiente, storage, e-mail, selo) e o que a organização decide dentro dele
(Configurações → Certificados, modelos, emissão, assinaturas). Status: implementado;
descreve o comportamento atual, não planos.

O _porquê_ do desenho fica em
[`certificates-signatures-implementation.md`](./certificates-signatures-implementation.md)
(assinatura remota e selo PAdES) e o que é guardado, em
[`certificates-privacy.md`](./certificates-privacy.md). A assinatura por link tem guia
próprio, [`signatures-setup.md`](./signatures-setup.md) — aqui ela aparece só como uma das
etapas. Instalação, env geral e servidor local ficam no [README raiz](../README.md).

## 1. A ordem importa mais que o resto

O primeiro certificado emitido **sela** as regras que definem o que o evento certifica:

| Selado no primeiro certificado           | Continua editável depois       |
| ---------------------------------------- | ------------------------------ |
| modo de emissão                          | registro de assinaturas no PDF |
| assinaturas exigidas para emitir         | documento do titular (escopos) |
| crédito de participação no evento        | emissor                        |
| carga mínima                             | verificação pública            |
| sobreposição de certificados             | nome por evento                |
| certificados de palestrante e monitor    | campos da conferência          |
| atividades com certificado por atividade | papéis por tipo de atividade   |

O selo existe porque mudar a regra depois de emitir deixa a mesma pessoa acumular
documentos que somam as mesmas horas. Reabrir só é possível pelo **dono do evento**, com
motivo (mínimo 10 caracteres), e **revoga todos os certificados ativos** — os PDFs já
baixados continuam existindo, mas `/validar` passa a mostrá-los como revogados.

Consequência prática: **configure as doze seções antes de emitir o primeiro certificado.**
Depois do primeiro, o que está na coluna direita ainda muda; o resto, não.

## 2. Fora do app

### 2.1 Banco e migrations

```bash
pnpm db:migrate          # local
pnpm db:migrate:prod     # produção, usa PRODUCTION_DATABASE_URL
```

As migrations criam `event_certificates`, `certificate_exports` (+ itens), `signature_requests`,
`signature_evidence`, `signature_handoffs`, as colunas do selo (`pdf_key`, `pdf_sha256`,
`sealed_at`, `seal_kind`, `seal_warnings`), `projects.certification_sealed_at` e
`projects.certificate_settings`.

### 2.2 Variáveis de ambiente

O schema é `packages/env/index.ts`; a referência completa está no README raiz. O que o
módulo de certificados consome:

| Variável                                                                                     | Sem ela                                                                                                                     |
| -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `SIGNING_IDENTITY_P12`                                                                       | **em produção a emissão falha**; em dev o PDF sai sem selo                                                                  |
| `SIGNING_IDENTITY_PASSPHRASE`                                                                | não abre o `.p12`                                                                                                           |
| `SIGNING_IDENTITY_KIND`                                                                      | o selo vale, mas `/validar` declara o perfil errado                                                                         |
| `TIMESTAMP_AUTHORITY_URL`                                                                    | o selo sai em **B-B**, sem hora provada por terceiro (a indisponibilidade do ACT nunca bloqueia)                            |
| `SIGNATURE_TOKEN_SECRET`                                                                     | **obrigatória em produção**: sem ela o convite não é gerado nem validado                                                    |
| `SIGNATURE_REQUEST_TTL_DAYS`, `SIGNATURE_OTP_TTL_MINUTES`                                    | padrões 7 dias e 10 minutos                                                                                                 |
| `EMAIL_PROVIDER` + `EMAIL_FROM`                                                              | **obrigatórias em produção**: sem provedor o convite e o código não saem                                                    |
| `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_PUBLIC_BASE_URL` | o PDF é renderizado a cada download e nunca fica cacheado; exportação ZIP, arte de fundo e biblioteca de assinaturas falham |
| `CRON_SECRET`                                                                                | `/api/cron/sweep` recusa rodar: convites não expiram nem mandam lembrete                                                    |
| `QSTASH_TOKEN` + `QSTASH_CURRENT_SIGNING_KEY` + `QSTASH_NEXT_SIGNING_KEY`                    | exportação grande fica presa em `na fila`; sem token nenhum ela roda inline                                                 |
| `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`                                        | rate limit de `/validar` e `/assinar` fica desativado (fail-open)                                                           |

Não configure em produção: `CERTIFICATES_ARCHIVE_GATE` (o gate de arquivamento é sempre
exigido; `off` é ignorado, com log) e `GOOGLE_FONTS_API_KEY` (só o script
`generate-catalog` usa).

`NEXT_PUBLIC_APP_URL` e `NEXT_PUBLIC_STORAGE_BASE_URL` entram no bundle **no build**: defina
antes de `pnpm build`, não só no runtime. `NEXT_PUBLIC_APP_URL` é o que os e-mails, o QR da
verificação e os links de assinatura imprimem.

### 2.3 Identidade do selo

O selo PAdES exige um PKCS#12. Duas opções:

- **ICP-Brasil A1 e-CNPJ** (pago) — o selo vale como assinatura qualificada; use
  `SIGNING_IDENTITY_KIND=icp_brasil`.
- **Autoemitida** (grátis) — a criptografia é real e a adulteração é detectável, mas o leitor
  mostra "identidade desconhecida" até alguém importar o certificado publicado em
  `/api/signing-certificate`. Use `SIGNING_IDENTITY_KIND=self_issued`.

```bash
# gere FORA do repositório: um .p12 na raiz está a um `git add -A` de virar histórico
openssl req -x509 -newkey rsa:2048 -nodes -days 1095 \
  -keyout selo.key -out selo.crt -subj "/CN=Verific Certificados/C=BR"
openssl pkcs12 -export -out selo.p12 -inkey selo.key -in selo.crt -passout pass:
base64 -w0 selo.p12
```

No Git Bash do Windows, prefixe com `MSYS_NO_PATHCONV=1` — sem isso o `-subj` é reescrito
como caminho do sistema. O `.p12` e a senha vão para `SIGNING_IDENTITY_P12` (base64) e
`SIGNING_IDENTITY_PASSPHRASE` (vazio no exemplo acima).

**Depois de configurar, reemita ou regere o PDF**: o selo entra na renderização, e
certificado já renderizado continua com `sealed_at` nulo até ser gerado de novo.

### 2.4 Carimbo do tempo (opcional)

`TIMESTAMP_AUTHORITY_URL` aponta para uma ACT RFC 3161 (por exemplo `http://freetsa.org/tsr`).
Com ela o selo sai **B-T**; sem ela, **B-B** com aviso registrado em `seal_warnings` e
visível em `/validar`. Falha da ACT nunca impede a emissão.

### 2.5 Storage S3

Bucket com leitura pública e `S3_FORCE_PATH_STYLE=true` (Supabase/R2). Três usos:

- `certificate-artwork/` — arte de fundo dos modelos (PNG/JPEG);
- `signature-art/` — biblioteca de assinaturas (PNG);
- `certificate-pdf/` — PDF renderizado por `v{templateVersion}`.

Sem storage, o download de um certificado individual ainda responde (o erro de escrita é
engolido de propósito), mas `pdf_key`, `pdf_sha256` e `sealed_at` nunca são gravados: a
verificação pública perde o hash e o selo, e os eventos `certificate.pdf_sealed` não são
registrados. Na prática, configure.

### 2.6 E-mail

`EMAIL_PROVIDER=console` imprime o e-mail no terminal — serve em dev, **não entrega nada** em
produção, e o código de 6 dígitos vai para o log do servidor. Escolha `ses` ou `resend` e
verifique o domínio de `EMAIL_FROM` (SPF/DKIM) antes de convidar signatários.

O módulo envia oito e-mails (`packages/api/notifications/types.ts`): certificados
disponíveis, convite para emissão do certificado, pedido de revisão da carga, carga mínima
não atingida, convite para assinar, código de assinatura, lembrete de assinatura e assinatura
registrada. A expiração de um convite **não** manda e-mail — só o lembrete, 48 h antes. O
status de cada envio aparece em **Dashboard → E-mails** e, por certificado, na coluna `Aviso`
de **Certificados → Emitidos** (`Na fila`, `Enviando`, `Avisado`, `Falhou`, `Sem cota`,
`Não enviado`).

Os três interruptores de notificação do schema (`notifications.sendAvailable`,
`sendMinimumNotMet`, `sendReadyToIssue`) ainda **não têm controle na tela**: vêm os três
ligados, e o único ajuste exposto hoje é o e-mail de carga mínima, dentro da seção **Carga
mínima**.

### 2.7 Cron

`vercel.json` agenda `/api/cron/sweep` para `0 3 * * *`; com `CRON_SECRET` definido, a Vercel
manda o header sozinha. É o que expira convites vencidos e manda o lembrete de 48 h — sem
ele, um convite vencido só é percebido quando alguém tenta abrir o link.

### 2.8 Fila (opcional)

Sem `QSTASH_TOKEN`, a exportação ZIP é processada **inline**, em série, na mesma requisição —
funciona para poucos certificados e pode estourar o `maxDuration` da rota. Se definir o token,
defina também `QSTASH_CURRENT_SIGNING_KEY` e `QSTASH_NEXT_SIGNING_KEY`: as rotas
`/api/jobs/certificate-render` e `/api/jobs/certificate-export` respondem 500 sem elas, e a
exportação fica presa em `na fila`.

## 3. Dentro do app — a base do evento

Antes de tocar em Configurações → Certificados, o evento precisa de dados que a carga horária
usa:

1. **Atividades com carga horária** (horas) ou **sessões com horário** — uma atividade sem
   nenhuma das duas não emite documento por atividade (o checkbox aparece desabilitado com o
   motivo).
2. **Presenças registradas** por atividade e check-in de credenciamento. A carga é sempre
   presença × carga; inscrição sem presença não gera horas.
3. **Formulário publicado** — sem ele as seções "Verificação pública" e "Campos da
   conferência" ficam vazias, e o titular não tem dados para conferir.

## 4. Dentro do app — Configurações → Certificados

Uma página, doze cartões, **um único botão "Salvar configurações"** no rodapé fixo: nada é
salvo por seção, e sair da página sem salvar perde as edições. A permissão é
`certificates.manage`.

| Cartão                                | O que decidir                                                                        | Padrão                       |
| ------------------------------------- | ------------------------------------------------------------------------------------ | ---------------------------- |
| **Quem emite**                        | `A organização emite` x `O participante emite sob demanda`                           | organização                  |
| **Assinaturas**                       | `Sem coleta` x `Coletar, sem bloquear` x `Exigir todas para emitir`                  | sem coleta                   |
| **Registro de assinaturas no PDF**    | Segunda página com quem assinou; e-mail, CPF e IP desligados                         | ligado, sem dados pessoais   |
| **Documentos do titular**             | Quais documentos o titular pode emitir (só vale em `sob demanda`)                    | os três ligados              |
| **Emissor**                           | Instituição, artigo (O/A), edição, sigla, modalidade                                 | vazio / O / presencial       |
| **Crédito de participação no evento** | Minutos fixos por dia **ou** períodos com hora de início/fim                         | fixo, 0 min                  |
| **Carga mínima**                      | Piso de minutos para o certificado do evento inteiro, e o e-mail neutro              | desligado                    |
| **Verificação pública**               | Nome completo ou mascarado; quais respostas do formulário aparecem                   | nome completo, nenhum campo  |
| **Certificados por atividade**        | Palestrante e monitor agregados ou por atividade; atividades liberadas; sobreposição | agregado / todas / bloqueada |
| **Nome por evento**                   | Permitir que o participante corrija o nome antes de emitir (sem selo)                | desligado                    |
| **Campos da conferência**             | Quais respostas o titular pode corrigir antes de emitir                              | nenhum                       |
| **Papéis por tipo de atividade**      | Termo (`palestrante`, `ministrante`, …) e gênero gramatical por categoria            | ver schema                   |

O que exige atenção:

- **Crédito de participação** é somado às horas das atividades. "Só creditar a quem
  assistiu alguma atividade" vem ligado de propósito: sem esse piso, um check-in no
  credenciamento vira certificado de horas para quem não assistiu nada. No modo por período,
  os períodos não podem se sobrepor.
- **Sobreposição bloqueada** (padrão) impede a mesma pessoa de ter o total do evento e as
  partes. Desligar mostra o alerta "Risco de uso indevido" e é uma decisão institucional, não
  um ajuste de tela: o titular passa a poder somar os PDFs.
- **Atividades liberadas**: sem nenhuma desmarcada, **todas** emitem, inclusive as criadas
  depois. Ao desmarcar a primeira, a lista inteira é materializada e atividades novas deixam de
  entrar sozinhas. A caixa de cima marca ou desmarca de uma vez as atividades que a lista está
  mostrando (o filtro), então desmarcar todas deixa o evento sem documento por atividade — o
  total do evento continua sendo emitido.
- **Papéis por tipo de atividade** alimentam `{{role}}`, `{{do_da}}`, `{{no_na}}` e
  `{{realizado}}` nos modelos. O rótulo na tela é a chave da categoria (`lecture`,
  `workshop`, …), não o nome em português.
- **Verificação pública** marca campos sensíveis ("Campo sensível — revise antes de expor")
  quando a resposta parece CPF, telefone, e-mail ou data. O padrão é não expor nada.

## 5. Modelos de certificado

Botão **Editar modelo** em Certificados abre o modelo do **Tipo** selecionado no filtro
(Participante, Monitor ou Palestrante). Há seis combinações — tipo × escopo — e o escopo é
escolhido dentro do editor; o certificado de participação no evento reusa o modelo do evento
inteiro. Não existe "novo modelo": o editor abre com um layout inicial pronto e a primeira
gravação cria o registro.

Fluxo mínimo:

1. **Arte de fundo** (3508 × 2480 px, 300 dpi, PNG ou JPEG). Ao subir, o editor mede a
   luminância e inverte texto neutro para manter contraste; o otimizador roda no servidor ao
   salvar.
2. **Blocos**: Texto, Campo (`{{participant_name}}`, `{{workload}}`, …), Imagem, QR, Código
   de verificação. O modal mostra onde cada campo aparece no PDF.
3. **Bloco de verificação** — sem QR **ou** código, o modelo fica **rascunho** (`Salvar
   rascunho`) e a emissão responde "Modelo ainda é rascunho: adicione o bloco de verificação
   antes de emitir". O QR tem lado mínimo de 15 mm.
4. **Legenda abaixo da assinatura** (só no bloco `signature`): nome, cargo, data e linha de
   autenticação, todos desligados — em certificado com arte o traço basta.
5. **Gerar amostra** antes de publicar; depois **Salvar e publicar**.

Toda gravação (inclusive o autosave de 30 s) incrementa a versão do modelo. O PDF guarda a
versão usada na emissão, então mudar o modelo não altera certificado já emitido — para aplicar
o novo layout é preciso reemitir.

## 6. Emissão

### Pela organização

1. **Arquive o evento.** Sem arquivamento a emissão está bloqueada ("Arquive o evento antes de
   emitir certificados"): o arquivamento congela inscrições e presenças.
2. **Certificados → Emissão**, com os filtros **Tipo**, **Escopo** e **Atividade**. A tabela
   mostra carga calculada e situação: `Elegível`, `Sem carga horária`, `Abaixo da carga
   mínima`, `Já possui o certificado`, `Bloqueado por sobreposição`.
3. **Como foi calculada** abre a memória de cálculo por pessoa — use antes de discutir carga
   com um participante.
4. **Emitir N** abre o diálogo com **Avisar por e-mail ao emitir** (desmarque para conferir o
   PDF antes) e, no escopo total com sobreposição bloqueada, a confirmação de que a pessoa não
   poderá emitir as partes depois.
5. **Emitidos** lista código, aviso e ações: **Avisar**, **Baixar**, **Reemitir** (novo código,
   anterior vira `Certificado substituído`), **Revogar** (com motivo). Certificados revogados
   saem da lista, mas continuam resolvendo em `/validar`.

### Sob demanda

Modo `O participante emite sob demanda` + os escopos em **Documentos do titular**. O titular
vê `/certificados/{evento}`, escolhe entre o **total do evento** e as **partes** e, quando o
total fecha as partes, marca "Entendo que, ao emitir o total do evento, não poderei emitir os
certificados avulsos deste evento". A confirmação de dados vem antes do PDF e só permite
corrigir os campos marcados em **Campos da conferência**.

A organização acompanha tudo em **Certificados → Emitidos** (`emitido pelo titular`) e dispara
os convites em **Notificações → Convidar participantes**.

## 7. Assinaturas

1. **Configurações → Certificados → Assinaturas**: `Sem coleta`, `Coletar, sem bloquear` ou
   `Exigir todas para emitir`. No modo exigido, um convite vivo bloqueia a emissão ("Faltam N
   assinaturas para emitir").
2. **Certificados → Assinaturas → Convidar signatário** (nome, e-mail, cargo, função, CPF
   opcional). Cada linha tem **Copiar link**, **Reenviar** (mata o link anterior), **Lembrar**
   e **Cancelar**.
3. O signatário abre `/assinar/{token}`, confirma a identidade com um código de 6 dígitos e
   assina no aparelho (traço, nome digitado ou imagem). O QR `/assinar/h/{código}` transfere a
   sessão para o celular em 120 s.
4. Só o bloco `signature` — ligado a uma assinatura da biblioteca — imprime "assinado
   eletronicamente". PNG enviado pelo painel entra como imagem e não recebe essa declaração.
5. **Registro de assinaturas no PDF** gera a segunda página; a trilha completa continua em
   `/validar`.

Detalhes de coleta, evidência, variáveis de ambiente (e como gerar cada uma) e teste manual
estão em [`signatures-setup.md`](./signatures-setup.md).

## 8. Checklist na ordem

1. `pnpm db:migrate` (ou `db:migrate:prod`).
2. Variáveis de ambiente: `SIGNING_IDENTITY_*`, `SIGNATURE_TOKEN_SECRET`, `EMAIL_*`, `S3_*`,
   `CRON_SECRET`, `NEXT_PUBLIC_APP_URL`.
3. Gerar/validar o `.p12` e conferir que a identidade carrega.
4. Publicar o formulário do evento e lançar atividades (carga ou sessões) e presenças.
5. **Configurações → Certificados**: as doze seções, de uma vez, e **Salvar configurações**.
6. **Editar modelo** para cada tipo/escopo que o evento vai emitir, com bloco de verificação;
   **Gerar amostra**; **Salvar e publicar**.
7. Se coleta assinatura no modo exigido: convidar e aguardar as assinaturas.
8. **Arquivar o evento.**
9. Emitir (ou liberar o modo sob demanda e convidar os titulares).
10. Conferir `/validar/{código}`, baixar o PDF e comparar o SHA-256; abrir o painel de
    assinaturas do Acrobat e confirmar `/SubFilter = ETSI.CAdES.detached`.

## 9. Conferência final

- `/validar/{código}` mostra `Certificado válido`, titular, carga e **Selo digital** com
  `PAdES B-T` (com ACT) ou `B-B` (sem), `Impressão digital` e `SHA-256 do arquivo`.
- O hash abaixo do PDF baixado bate com o da página.
- `Baixar o certificado do selo (.cer)` responde em `/api/signing-certificate`.
- Com assinatura coletada, o PDF tem a segunda página **Registro de assinaturas**.
- Exportação ZIP: `/dashboard/certificates/exports/{id}` sai de `na fila` para o botão
  **Baixar ZIP**.

## 10. Scripts úteis

| Comando                                                     | Para quê                                                                      |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `pnpm --filter @verific/api seed:certificates`              | evento de teste com um titular por regra de borda e certificados pré-emitidos |
| `pnpm --filter @verific/api cleanup:monitor-attendance`     | limpeza de presenças de quem virou monitor (dry-run por padrão)               |
| `pnpm --filter @verific/api backfill:certificate-reception` | credita a recepção em certificados emitidos antes da regra                    |
| `pnpm --filter @verific/api email:dev`                      | prévia dos e-mails em `localhost:3001`                                        |

O seed cria o evento já arquivado, com um titular por regra de borda, e pré-emite os
certificados: cada código gerado abre em `/validar`.

## 11. Quando algo não funciona

| Sintoma                                                    | Causa provável                                                                                                      |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| "Arquive o evento antes de emitir certificados"            | evento não arquivado; em produção o gate não pode ser desligado                                                     |
| "Modelo ainda é rascunho: adicione o bloco de verificação" | modelo sem QR nem código de verificação                                                                             |
| Prévia não carrega                                         | mesmo motivo acima, ou evento sem atividades/presenças                                                              |
| "Faltam N assinaturas para emitir"                         | política `required` com convite vivo                                                                                |
| PDF baixa, mas `/validar` mostra "Sem selo digital"        | `SIGNING_IDENTITY_P12` ausente no ambiente da renderização                                                          |
| PDF sempre renderizado, exportação ZIP falha               | `S3_*` incompleto                                                                                                   |
| Convite ou código não chega                                | `EMAIL_PROVIDER=console`, domínio não verificado ou cota diária estourada                                           |
| Exportação presa em `na fila`                              | `QSTASH_TOKEN` definido sem `QSTASH_*_SIGNING_KEY`                                                                  |
| "Este link não abre"                                       | convite reenviado (o anterior morre), expirado ou cancelado                                                         |
| Carga de alguém parece errada                              | conferir presenças e "Como foi calculada"; monitor com presença residual no histórico: `cleanup:monitor-attendance` |
| Precisa mudar uma regra depois de emitir                   | **Reabrir emissão** (dono do evento): revoga os certificados ativos                                                 |
