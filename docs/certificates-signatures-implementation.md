# Certificados — coleta de assinatura e selo digital: por que a estrutura ficou assim

Este documento explica **as decisões de arquitetura** da implementação descrita em
`plans/certificates-signatures.md`. O plano diz o que construir; aqui está o porquê de cada
escolha que mexeu em código que já existia, e o que ficou de fora.

Status: implementado em `feat/certificates-signatures`. Nada aqui depende de feature flag;
o módulo entra desligado por configuração de evento (`signaturePolicy`), não por código.

## 1. O problema de estrutura, antes do problema de assinatura

O modelo de certificados existente tinha três propriedades que não podiam ser quebradas:

1. **O PDF é um snapshot.** `event_certificates.snapshot` congela os dados na emissão, e o
   layout vem de `document_templates` versionado. Reemitir cria outro registro.
2. **O renderer é puro.** `renderCertificatePdf` recebe layout + snapshot + arte e devolve
   bytes. Nenhum acesso a banco, storage ou URL assinada dentro dele.
3. **A assinatura é uma imagem na biblioteca do evento.** `event_signatures` guarda um PNG
   que a organização subiu; o layout referencia por `signatureId`.

A coleta remota ameaçava as três ao mesmo tempo: precisava de estado (convite, código,
assinatura), de I/O na hora de desenhar (imagem privada, URL assinada) e de uma noção de
proveniência para diferenciar "esta pessoa assinou" de "alguém colou um PNG".

A decisão central foi **não criar um segundo caminho de renderização**. O pedido de
assinatura termina materializando uma linha em `event_signatures`, exatamente como se a
organização tivesse subido a imagem. O editor de modelos, o gate de emissão e o renderer
continuam sem saber que existe assinatura remota — com uma exceção deliberada:
`event_signatures.origin`.

## 2. `event_signatures.origin`: a única coluna que o renderer precisava

`origin` (`manual` | `remote`) existe porque o PDF precisa dizer a verdade. Uma imagem
enviada pela organização não foi assinada por ninguém: ela foi colada. Só a assinatura
coletada por link imprime a linha "assinado eletronicamente", o nome de quem assinou e o
método de autenticação.

A alternativa seria juntar `event_signatures` com `signature_requests` no renderer. Foi
descartada por dois motivos:

- o renderer voltaria a depender do banco (propriedade 2 acima);
- a proveniência passaria a depender de uma linha que pode deixar de existir (o pedido é
  revogável), enquanto o que está impresso no PDF é permanente.

Guardar o fato (`origin`) onde ele não some é mais simples do que derivá-lo de uma tabela
mutável. O vínculo com o pedido continua existindo para auditoria
(`signature_requests.signature_id`), mas não é ele que decide a impressão.

## 3. Token do link: derivado, não sorteado

O token é `base64url(uuid do pedido) + "." + HMAC-SHA256(segredo, uuid:versão)`.

A primeira versão guardava só o sha256 de um token aleatório. Ela quebrou ao ligar o
e-mail: o serviço de notificações **reconstrói as props a partir do banco** em cada
tentativa, então um token que nunca é gravado não pode ser reenviado nem copiado do
painel — e "reenviar convite" e "copiar link" são requisitos de produto, não extras.

Derivar resolve as três pontas de uma vez:

- **nada de segredo em repouso** (só o HMAC do código, ver abaixo);
- **o link é reconstruível para sempre**, inclusive dias depois, para reenvio e suporte;
- **revogação explícita** por `token_version`: reenviar incrementa a versão e mata o link
  anterior, sem apagar linha nem inventar estado.

O uuid viaja em claro dentro do token porque não é credencial: sozinho não abre nada, e a
comparação do HMAC é feita em tempo constante.

## 4. Código de confirmação: aleatório, fora da fila

Aqui a resposta é o oposto da anterior, e a diferença é o que importa.

O plano original considerava um código derivado (determinístico, chaveado no pedido e na
expiração) para não ter de mudar o contrato das notificações. **Foi descartado**: um código
que pode ser recomputado dias depois não é de uso único. Quem tivesse acesso ao banco e ao
segredo reconstruiria todos os códigos válidos. Guardar o sha256 simples também não serve —
10^6 combinações caem por força bruta offline em segundos.

O que ficou:

- código **sorteado** (`randomInt`, 6 dígitos), entregue uma vez;
- persistido só como **HMAC** com o segredo do sistema e o id do pedido como separador de
  domínio (`signatures/otp.ts`);
- janela curta, tentativas contadas, e `authenticatedAt` como o que autoriza
  `submitSignature` — sem isso, um link que já passou pelo código ficaria armado para
  sempre.

Isso exigiu uma mudança estrutural no serviço de notificações, descrita a seguir.

## 5. `sendNotificationNow` e `payloadMode`: um payload que não pode ser reconstruído

O serviço de notificações tinha um contrato claro: nada de props persistidas, tudo
reconstruído por `buildProps` a partir de `entityRefs`. É o que permite reprocessar uma
linha três dias depois e é o que torna a tabela `notifications` auditável sem guardar
conteúdo.

O código de confirmação não cabe nesse contrato, e fingir que cabe seria pior. Duas
mudanças pequenas e explícitas, em vez de um caso especial escondido:

- `payloadMode: "supplied"` no registry, para tipos cujo payload é uma coisa que existe
  uma única vez (um código, um segredo). Tipos nesse modo não declaram `buildProps`.
- `sendNotificationNow`, que grava a linha **já com os props** e processa na hora, em vez
  de enfileirar. O signatário está olhando a tela; enfileirar só adicionaria latência a um
  e-mail que já é o caminho crítico.

Reprocessar uma linha dessas passa a ser honestamente `skipped` com razão
`payload_unavailable`, em vez de um erro de renderização falso. Os props não são
persistidos, mas a linha existe: fica registrado que um código foi enviado para aquele
endereço, quando e por qual provedor — sem o código.

O resto do sistema continua usando `payloadMode` padrão (reconstruído). A exceção é uma
propriedade do tipo de notificação, visível na leitura do registry, não um `if` no serviço.

## 6. "Intransferível" é o código de confirmação, não o texto do e-mail

O e-mail diz que o link é pessoal e intransferível, porque a lei e o bom senso pedem aviso.
Mas o aviso não é o mecanismo. O mecanismo é o código: quem abre o link ainda precisa de
acesso à caixa de e-mail do signatário.

O risco residual (link encaminhado **mais** caixa compartilhada) não é resolvido por
software. A postura adotada foi revelá-lo em vez de escondê-lo: o painel mostra à
organização o que foi coletado (IP, dispositivo, método, instantes), e o PDF declara o
método em vez de sugerir uma garantia que não existe.

Consequência de estrutura: `resolveSigningView` **nunca** avança o pedido para um estado que
autorize alguma coisa. Os gateways de e-mail fazem GET em todo link da mensagem, então abrir
a página não pode valer como prova de nada. O único efeito da leitura é registrar
`firstViewedAt` e uma evidência `link_viewed` — informação de painel, gravada uma vez só,
com `is null` no `where` para que o segundo GET não sobrescreva nem duplique. Os estados que
importam (`authenticated`, `signed`, `declined`) só saem de um POST explícito do usuário.

## 7. QR: transfere a sessão, nunca o token

O QR carrega um código curto, de uso único, com 120 s de vida, e nada mais. Se ele
carregasse o token do pedido, um print de tela viraria uma credencial transferível — o
oposto do que o link promete.

O desenho tem três peças: `codeHash` (o que o QR mostra), `deviceSecretHash` (o que fica na
memória do computador e nunca vai para o QR) e o status (`pending` → `claimed` →
`consumed`). O celular que abre o código **continua obrigado a pedir o seu próprio código
por e-mail**. É por isso que a passagem de dispositivo é uma tabela própria
(`signature_handoffs`) e não um campo do pedido: são estados de vida diferente, e apagar o
handoff no sweep não pode apagar o pedido.

## 8. Trilha de evidências: encadeada, append-only, e sem promessa exagerada

`signature_evidence` guarda `hash = sha256(canônico(seq, type, ip, ua, payload) + prevHash)`.
O objetivo é detectar edição de linha antiga, não provar autenticidade — o banco é nosso, e
a prova criptográfica é o selo do PDF. Por isso a trilha é descrita como **dossiê**, e a
documentação não a vende como "à prova de adulteração".

Duas regras que viraram código e que sustentam o resto:

- nunca há UPDATE nem DELETE: a linha nasce na mesma transação da mudança de estado;
- o payload só aceita escalares não sensíveis e hashes — nunca o token, nunca o código.

`appendEvidence` trava a linha do pedido (`for update`) antes de calcular `seq`, porque duas
requisições concorrentes do mesmo link (o celular e o desktop, por exemplo) gerariam o mesmo
`seq` e o índice único derrubaria a segunda.

## 9. Selo PAdES: onde ele mora, e por que o renderer continuou puro

Duas assinaturas diferentes aparecem no produto, e confundi-las seria o erro mais caro:

|                      | o que é                                 | onde vive                                 | o que prova                                                        |
| -------------------- | --------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------ |
| atestação do titular | assinatura eletrônica (imagem + dossiê) | `event_signatures` + `signature_evidence` | que aquela pessoa, autenticada por código, aceitou aquele conteúdo |
| selo do emissor      | assinatura digital PAdES                | `signatures/seal-pdf.ts`                  | que o arquivo foi emitido por nós e não foi alterado depois        |

O selo roda em `certificates/certificate-pdf.ts`, o único lugar do sistema que produz os
bytes finais. Ele **não** entra no renderer: o renderer continua recebendo arte pronta e
devolvendo PDF, e é por isso que ele permanece testável sem banco.

A ordem importa: renderiza → sela → **calcula o sha256 dos bytes finais** → grava. Assinar
muda o arquivo, então um hash calculado antes seria o hash de outro PDF. É esse hash que a
verificação pública exibe e que o termo de assinaturas compromete.

Degradação é explícita, nunca silenciosa:

- sem `SIGNING_IDENTITY_P12` em desenvolvimento → o PDF sai sem selo, as colunas
  `sealed_at`/`seal_kind` ficam nulas, e a página `/validar` diz "sem selo digital" em vez
  de omitir o bloco;
- falha da autoridade de carimbo do tempo (TSA) → o selo cai para `B-B` e o motivo vai para
  `seal_warnings`, exibido na verificação. O PDF continua válido; o que se perde é a prova
  de _quando_ ele passou a existir;
- sem identidade **em produção** → erro, não degradação. Emitir certificado de evento real
  sem selo seria descobrir o problema no dia em que alguém questionar a autenticidade.

### Registro de assinaturas: a segunda página, dentro do selo

O plano (§7.4) pedia um **termo por evento**, com raiz de Merkle sobre os hashes dos
certificados. O que existe hoje é outro artefato: uma **página de registro por
certificado**, desenhada pelo renderer antes de selar. São complementares — o termo continua
pendente, e o registro resolve o caso mais comum: alguém encaminha um PDF e o destinatário
precisa saber quem assinou.

Decisões que valem para quem mexer depois:

- **Dentro do arquivo, não só no site.** O dossiê em `/validar` só serve a quem tem o código e
  rede. A página 2 viaja com o PDF, e o selo do emissor cobre as duas páginas — adulterar o
  registro quebra o selo do mesmo jeito que adulterar o certificado.
- **Desenhada antes do selo.** `renderCertificatePdf` recebe `signatureLog: { entries, options }`
  e desenha antes de `pdf.save()`; o selo roda depois, em `certificate-pdf.ts`, sobre os bytes
  finais. O renderer continua puro: não lê banco, recebe as entradas prontas de
  `resolveSignatureArt`.
- **Página em branco, sem a arte do evento.** Arte de fundo costuma ser escura ou texturizada;
  sobre ela o corpo de 8,5 pt some. O registro é a parte que precisa ser lida, não admirada, e um
  retângulo branco no meio da arte ficaria pior que uma página limpa.
- **Sem numeração de página.** A página 1 é o que a organização desenhou; um "Página 2" impresso
  por nós é mobília de layout que ninguém escolheu. A continuação, quando há muitas assinaturas,
  se anuncia pelo título no topo.
- **E-mail, CPF e IP fora do padrão.** O PDF circula e não volta. O mínimo que a assinatura
  atesta (nome, cargo, método, instantes, cabeça da trilha) vai sempre; o resto é opt-in por
  evento, em Configurações → Certificados.
- **Fora de `SEALED_SETTING_KEYS`.** As preferências de impressão mudam e o PDF é reemitido; se
  entrassem no bloco selado, cada ajuste de legenda invalidaria a configuração que a política de
  emissão sela.

### Como conferir o selo sem abrir um leitor

O selo não tem teste automatizado: gerar um P12 depende do `openssl` do
ambiente, e um certificado de mentira no CI testaria mais o `openssl` do que o
nosso código. A conferência é manual, com um P12 de desenvolvimento (seção 16)
e um PDF qualquer:

```
# 1. assinar (NODE_ENV=development + SIGNING_IDENTITY_P12 no ambiente)
tsx <script que chama sealCertificatePdf e grava o PDF>

# 2. extrair o ByteRange e o PKCS#7 do PDF selado
openssl cms -verify -binary -inform DER -in sig.der -content content.bin \
  -noverify -out verified.bin
```

`CMS Verification successful` significa que os bytes cobertos pelo
`/ByteRange` — que são o PDF inteiro, menos o espaço reservado do
`/Contents` — estão assinados pela chave do P12. Alterar um único byte dentro
do intervalo faz a verificação falhar, que é a garantia que a página
`/validar` promete. O `/SubFilter` do dicionário deve ser
`ETSI.CAdES.detached`: é o que identifica PAdES, e é o que o Adobe procura
para exibir a assinatura como válida.

E, para o caminho de degradação, apontar `TIMESTAMP_AUTHORITY_URL` para um
endereço que não responde tem de produzir `kind: "B-B"` com o aviso
`timestamp_unavailable` — não uma exceção.

## 10. Publicar a identidade do selo: `/api/signing-certificate`

Um selo válido cujo certificado não é de uma AC pública aparece no Adobe como "identidade
desconhecida". Publicar o DER fecha o ciclo: a página `/validar` mostra o fingerprint
SHA-256, o arquivo baixado tem de ter o mesmo fingerprint, e importado no leitor ele passa a
mostrar o emissor.

O plano dizia `/.well-known/`. A implementação usa `/api/signing-certificate` porque ponto
em segmento de rota do Next é fonte de atrito (resolução de arquivo, cache, alguns proxies),
e o ganho do caminho "bonito" era estético. **Desvio registrado de propósito**; se algum dia
o certificado for qualificado ICP-Brasil, aí sim vale mover para `/.well-known/`, porque
nesse caso leitores e validadores de terceiros procuram ali.

## 11. Configuração de política selada junto com as regras de emissão

`signaturePolicy` entrou em `SEALED_SETTING_KEYS`. O raciocínio é o mesmo que já valia para
carga mínima e política de sobreposição: a política de assinatura decide _o que_ o
documento certifica. Mudá-la depois que certificados existem produziria dois documentos com
a mesma aparência e garantias diferentes, e quem recebeu o primeiro não consulta a
verificação pública para descobrir que a regra mudou.

Entrar no selo significa: para alterar, é preciso reabrir a emissão, o que revoga os
certificados ativos na mesma transação. É caro de propósito.

## 12. `clientRequestMeta` importado direto do pacote

`packages/api/lib/request-meta.ts` é importado diretamente pelos componentes de servidor em
vez de atravessar o contexto do tRPC. O motivo é escopo: o contexto do dashboard carrega
sessão, projeto e permissões; IP e User-Agent são evidência de um fluxo público que não tem
sessão nenhuma (`/assinar/<token>`). Enfiar isso no contexto obrigaria todo procedure a
carregar campos que só quatro usam, e ainda acoplaria a página pública ao contexto
autenticado.

A função é pura sobre `Headers`, tem teste próprio e não conhece tRPC. O import profundo é o
preço de manter os dois mundos separados — e é o motivo de o módulo estar listado em
`packages/api/package.json#exports`.

## 13. Migrações: estritamente aditivas

`main` já está em produção — existe evento esperando este módulo para emitir certificados.
Nada foi removido, renomeado ou "squashado": só `ADD COLUMN` com default, tabelas novas e
índices novos.

Consequências práticas que valem para quem for mexer depois:

- coluna nova em tabela existente sempre aceita `NULL` ou tem default com `NOT NULL`;
- índice único parcial (`signature_requests_live_unique`) em vez de restrição que exigiria
  limpeza de dados;
- o sweep de expiração preenche linhas antigas por transição de estado, não por backfill
  destrutivo.

## 14. Desvios em relação ao plano

| Plano                                           | Implementado                                       | Por quê                                                                                                                                          |
| ----------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `template_ids` no pedido de assinatura          | removido                                           | o vínculo real é o elemento `signature` do layout; uma lista guardada seria uma segunda verdade, que sai de sincronia no primeiro modelo editado |
| código de confirmação determinístico            | aleatório + `sendNotificationNow`                  | um código recomputável não é de uso único (seção 4)                                                                                              |
| `/.well-known/` para o certificado do selo      | `/api/signing-certificate`                         | atrito de rota no Next; ver seção 10                                                                                                             |
| selo obrigatório em qualquer ambiente           | obrigatório em produção, opcional em dev           | desenvolvimento não deve exigir P12 para renderizar certificado                                                                                  |
| `resolveSigningView` como quem "abre" o convite | só registra a primeira abertura; não autoriza nada | gateways de e-mail fazem GET em todo link (seção 6)                                                                                              |
| termo de assinaturas por evento (plano §7.4)    | página de registro por certificado                 | o termo continua pendente; o registro atende o caso do PDF encaminhado, e a página 2 viaja dentro do selo (seção 9)                              |
| dossiê só em `/validar`                         | dossiê também impresso no PDF                      | a prova precisa viajar com o arquivo; PII continua opt-in e a fonte completa segue na verificação                                                |

## 15. O que ficou de fora, de propósito

- **Certificado ICP-Brasil do signatário.** Assinatura qualificada de pessoa física exige
  provedor homologado (D4Sign, Clicksign e afins) ou A3/A1 do titular. O produto entrega
  assinatura eletrônica com evidências, e declara isso.
- **`B-LT`/`B-LTA` no selo.** Depende de coletar revogação (OCSP/CRL) da AC e de carimbo em
  cadeia. O campo `seal_kind` já aceita os níveis, o que falta é a implementação.
- **Comparação automática do hash pelo usuário.** A verificação mostra o SHA-256; calcular o
  hash do arquivo baixado e comparar ainda é manual.
- **Prova de vida ou biometria.** Fora do escopo de assinatura eletrônica simples.

## 16. Configuração

Tudo é opcional na importação do env — subir sem isso nunca quebra o boot. O que
muda é o que acontece em runtime, e de propósito:

| Variável                      | Ausente em dev                        | Ausente em produção |
| ----------------------------- | ------------------------------------- | ------------------- |
| `SIGNING_IDENTITY_P12`        | certificado sai sem selo              | erro na emissão     |
| `SIGNING_IDENTITY_PASSPHRASE` | tratada como vazia                    | idem                |
| `SIGNING_IDENTITY_KIND`       | `self_issued`                         | idem                |
| `SIGNATURE_TOKEN_SECRET`      | subchave HKDF de `BETTER_AUTH_SECRET` | erro                |

Em produção, `SIGNING_IDENTITY_KIND=icp_brasil` com um A1 e-CNPJ é o que faz o selo
valer como assinatura qualificada; com identidade autoemitida o produto continua
honesto (selo verificável, ressalva visível na verificação), mas não promete mais do
que entrega. Girar `SIGNATURE_TOKEN_SECRET` invalida **todos** os links vivos — os
pedidos precisam ser reenviados.

O passo a passo para gerar uma identidade de desenvolvimento, ligar as variáveis e
testar o fluxo inteiro fica em [`signatures-setup.md`](./signatures-setup.md).

## 17. Riscos que permanecem

- **Caixa compartilhada + link encaminhado.** Mitigado por código por e-mail, visível na
  evidência, não eliminado.
- **Selo autoemitido.** A criptografia é real e detecta adulteração, mas sem AC pública o
  leitor mostra "identidade desconhecida" até importar o `.cer`. A página `/validar` diz
  isso com todas as letras e nunca escreve "assinatura qualificada".
- **Fila de e-mail e o código fora dela.** Se o provedor estiver fora do ar quando o
  signatário pede o código, a rodada automática não consegue reenviar o mesmo código — o
  payload não existe mais. Ele pede de novo e recebe outro. Foi uma troca consciente: retry
  de um código de uso único exigiria guardá-lo em claro.
- **Relógio.** Carimbo do tempo depende de TSA externa; sem ela, a data que o PDF declara é
  a nossa, e a verificação diz que o selo é `B-B`.

## 18. A arte da assinatura no tema escuro

A assinatura sempre foi traço escuro sobre fundo transparente — é isso que o renderer
compõe sobre a arte do certificado, sem caixa branca em volta. O tema escuro quebrou a
premissa em dois lugares, e a correção é a mesma nos dois: **inverter só a exibição**.

- **Pad de coleta** (`/assinar/[token]`): o canvas recebe `dark:invert`. O filtro é de
  composição, então o PNG continua com a tinta escura. Trocar a cor do traço no
  `SignaturePad` teria produzido uma assinatura branca — invisível no PDF, que é impresso
  no branco.
- **Biblioteca de assinaturas** (página e painel do editor): a chapa e o traço são
  pintados em elementos diferentes, no componente `SignatureArt`. A chapa fica no
  invólucro — branca no claro, `bg-card` no escuro — e só a imagem é invertida. Inverter
  o par no mesmo elemento deixava um retângulo preto no tema escuro, e é o que o
  organizador via. A mistura (`multiply` no claro, `screen` no escuro) resolve o que veio
  no arquivo: fundo branco opaco some nos dois temas, em vez de virar caixa preta ou
  branca. O arquivo guardado não muda.

A **prévia do documento** no editor fica de fora, de propósito: ela mostra o que vai ser
impresso, e inverter por tema de navegador faria o editor mentir sobre o PDF. Para modelo
de arte escura existe o controle `tone: "invert"` do próprio bloco, que vale igual no
editor e no arquivo.

### O fundo chapado do arquivo

A mistura resolve a exibição, não o documento. O PNG que o organizador sobe muitas vezes
tem fundo branco opaco (recorte de papel) ou preto (rubrica clara sobre foto), e isso
aparecia como caixa atrás do nome no editor e no PDF. `removeArtBackground`
(`packages/api/certificates/art-background.ts`) converte esse fundo em transparência na
hora de mostrar e de imprimir — o objeto guardado continua intacto:

- **PDF**: o bloco `signature` desenha com `background: "clear"` no `drawImageAt`, então a
  caixa também não sai nos certificados antigos, quando reimpressos.
- **Editor**: a arte da prévia vem de `artUrl` (`listSignatures`), servido por
  `/api/signatures/[id]/art` — sessão e permissão de certificados no evento —, com `v` =
  `updated_at` para o cache do navegador cair quando a imagem é trocada. A miniatura da
  biblioteca continua em `previewUrl`: ela é uma chapa de exibição, com `SignatureArt`
  misturando o que veio no arquivo, e não o desenho impresso.

Quem decide é a moldura da imagem: opaca e de cor uniforme, perto do branco ou do preto,
é fundo. O traço é o pixel mais distante dela; cada pixel vira cobertura (alfa)
proporcional, com a cor desmultiplicada para não deixar halo claro sobre arte escura.
Imagem que já tem alfa na moldura, papel amarelado e foto ficam como estão.

## 19. Desenhar no celular: ampliar e girar

Em pé, o celular não tem largura para um traço à mão. O pad de coleta
(`SignaturePadInput`, usado em `/assinar/[token]`) tem um botão **Ampliar** que leva a
área de desenho para a janela inteira e, no Chrome do Android, entra em tela cheia e
trava a orientação em paisagem. A trava só vale em tela cheia, então ela vai junto com o
`requestFullscreen` — e é o que resolve para quem está com o giro automático desligado. O
Safari do iPhone não tem nem `requestFullscreen` nem `ScreenOrientation.lock`: lá a
sobreposição ocupa a tela e uma dica pede para deitar o aparelho. A dica só aparece em
tela estreita em pé (abaixo de 640 px de largura); num monitor em janela retrato ela
mentiria sobre o que fazer.

Redimensionar o canvas zera o traço, e a área muda de tamanho o tempo todo: girar o
aparelho, abrir o modo ampliado, a barra do navegador aparecer. Por isso o `resize` guarda
os pontos crus do `signature_pad` e os devolve reescalados para a área nova
(`components/certificates/signature-stroke.ts`, coberto por `signature-stroke.test.ts`).
A geometria acompanha a área, e voltar ao tamanho anterior devolve o desenho pixel a pixel.
Sair da tela cheia pelo gesto do sistema, apertar `Esc` ou tocar em **Concluir** desmonta
o modo, para ninguém ficar preso numa sobreposição que já não ocupa a janela.

### A espessura do traço muda, e é esperado

O `signature_pad` não guarda a largura da pena: guarda `x`, `y`, `time` e `pressure` por
ponto e rederiva a largura de `velocidade = distância / Δtime` a cada redesenho, presa
entre `minWidth` 0.8 e `maxWidth` 2.6 CSS px. O rescalonamento mexe nas posições e deixa os
tempos como estavam; estreitar a área encurta as distâncias com o mesmo Δtime, a velocidade
cai e a pena engrossa. Medido no Chromium, traço desenhado numa área de 758 px e depois
estreitado para 378 px: 2.85 px de tinta média → 3.73 px (+31%); de volta a 758 px, os
pixels ficam idênticos aos originais. Na prática, girar no meio da assinatura deixa a parte
já desenhada mais grossa que os traços feitos depois do giro.

Isso fica como está porque a escala é anisotrópica (o eixo x muda ~0.5, o y ~1.0) e
espessura é um escalar: não existe valor que preserve as duas direções. Escalar também os
`time` pelo fator de x consertaria o traço horizontal e erraria o vertical. Duas coisas a
**não** fazer: `velocityFilterWeight: 0` para "estabilizar" a largura, que achata a
assinatura inteira numa linha de espessura única no primeiro giro; e multiplicar os `time`
absolutos (≈ 1,7 × 10¹² ms) por fatores, porque a precisão do Δtime se degrada até dois
pontos empatarem — e Δtime zero vira um segmento de `maxWidth`. O que chega ao PDF é o
bitmap da tela no momento do envio (`toDataURL` é `canvas.toDataURL()`), então a espessura
enviada é sempre a que a pessoa viu.
