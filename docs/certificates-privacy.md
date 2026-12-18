# Certificados — o que é armazenado e por quê

**Para participantes:** o que aparece no seu certificado e na página pública de verificação.

## O que o certificado contém

Ao emitir um certificado, gravamos um **snapshot imutável** — uma fotografia dos dados naquele momento:

- **Nome por evento** (`participants.display_name`, com fallback para o nome da conta): é o nome que aparece no certificado. Você pode corrigi-lo antes do arquivamento do evento quando o organizador permite; depois disso, só a organização corrige via reemissão.
- **Carga horária em minutos**: soma das atividades assistidas + crédito de recepção, conforme a regra do evento.
- **Função** (participante, monitor, palestrante ou termo por tipo de atividade) e, em certificados por atividade, **título, tipo, data e duração** da atividade.
- **Valores do formulário de inscrição usados no modelo** (por exemplo, curso ou instituição, se o modelo citar `{{curso}}`). Só os campos que o modelo usa são copiados; edições posteriores na inscrição não alteram certificados já emitidos.
- **Dados do evento**: nome, período, instituição emissora, edição, sigla e modalidade.
- **Código de verificação** (único) e data de emissão.

O PDF é gerado a partir desse snapshot e do modelo do evento. Revogar ou reemitir nunca altera o snapshot antigo: a reemissão cria um novo certificado e marca o anterior como substituído.

## O que a página pública de verificação mostra

Em `/validar/<código>` mostramos apenas:

- status (válido, revogado ou substituído, com link para o substituto),
- nome do titular (completo ou mascarado, conforme o evento),
- função, título da atividade (quando houver), carga horária, data de emissão,
- nome e período do evento, instituição emissora,
- campos do formulário **explicitamente liberados** pelo organizador (nenhum por padrão), inteiros ou mascarados.

Nunca juntamos de volta aos dados de inscrição na verificação: tudo vem do snapshot. Cada campo liberado aparece inteiro ou **mascarado**, e o mascaramento segue a regra do documento:

- **CPF:** só os dígitos centrais — `***.456.789-**`. O começo e os dois dígitos verificadores somem.
- **RG** (e identidade/documento): somem os dois primeiros números e o dígito verificador — `**.345.678-*`.
- **E-mail:** some o endereço e fica o domínio — `***@example.com`.
- **Demais campos:** ficam as duas últimas letras ou dígitos (`**AL`, `**/**/**90`).

O que sobra basta para o titular reconhecer o próprio documento e não serve para procurá-lo em outro lugar. Campo sensível (CPF, RG, telefone, e-mail, nascimento…) nunca vai inteiro: o seletor da organização não oferece "Completo" e a resposta da verificação mascara de qualquer forma.

## Por que guardamos assim

- **Auditabilidade:** qualquer pessoa pode verificar um código sem expor dados além do necessário.
- **Imutabilidade:** o certificado vale pelo que foi atestado na emissão, não pelo que mudou depois.
- **Minimização (LGPD):** a página pública só revela o que o organizador liberou; o resto fica restrito ao titular e à organização.

## Assinatura remota: o que a coleta guarda

Quando a organização convida alguém para assinar (ver
`plans/certificates-signatures.md`), a pessoa não tem conta na plataforma e mesmo
assim entrega dados. O que fica gravado:

- **Identificação do signatário:** nome e cargo como vão impressos, e-mail
  (destino do link, normalizado em minúsculas) e CPF, este opcional e só
  quando a instituição exige.
- **Autenticação:** o método usado (`email_otp`), o instante em que o código
  foi conferido, a impressão digital do acesso (IP + User-Agent) e a
  trilha de evidências do pedido — sequência append-only, encadeada por
  hash, com IP, User-Agent e instantes de cada passo (convite visto, código
  pedido, código conferido, assinatura enviada, recusa, revogação).
- **A imagem da assinatura:** o traço desenhado ou a imagem enviada, que vira
  uma linha normal de `event_signatures`, igual à que a organização subiria
  à mão.

O que **nunca** é gravado: o código de confirmação em claro (só o HMAC com
validade curta), o token do link (derivado por HMAC, nunca persistido) e o
segredo do QR de passagem para o celular (só o hash, e some em 120 s).

O que o certificado **imprime** é decisão do modelo, não da coleta: o bloco
de assinatura tem chaves próprias para nome, cargo, data e a linha “assinado
eletronicamente”.

### A página de registro

Com assinatura coletada, o PDF pode levar uma segunda página — o **registro de
assinaturas** — com quem assinou, cargo, função, método, os instantes de cada
passo (convite enviado, link aberto, código conferido, assinatura registrada) e
a cabeça da trilha de evidências (SHA-256). Ela existe para que a prova viaje
junto com o arquivo: quem recebe um PDF encaminhado lê o dossiê sem acesso ao
painel.

E-mail, CPF e IP **não** entram por padrão. São três caixas separadas em
Configurações → Certificados, desligadas de fábrica. Marcar uma delas faz aquele
dado circular dentro do arquivo, inclusive depois de um pedido de eliminação: o
PDF já saiu do nosso controle e não há como recolhê-lo. O caminho recomendado é
deixar desligado e apontar para `/validar`, que continua sendo a fonte completa,
atual e revogável.

A página de registro herda a retenção do certificado que ela acompanha. Revogar
ou reemitir produz um arquivo novo; o antigo continua dizendo o que dizia, e por
isso o dossiê que o sustenta também não some.

### Intransferibilidade, com todas as letras

O e-mail diz que o link é pessoal e intransferível. O que de fato sustenta
isso é o código de confirmação: quem abre o link ainda precisa de acesso à
caixa de e-mail do signatário. A cópia encaminhada, portanto, não basta.

O risco residual é honesto e vale dizer: link encaminhado **mais** caixa
compartilhada (secretaria que lê `secretaria@…`) permite que um terceiro
assine no lugar do titular. Nenhum sistema resolve isso sem prova de
identidade presencial ou certificado ICP-Brasil do signatário. Por isso o
painel mostra à organização o que foi coletado, e o selo do PDF declara o
método usado em vez de sugerir uma garantia que não existe.

### Base legal e retenção

- **Base legal:** execução de contrato e obrigação legal de comprovar a
  autenticidade do documento emitido (LGPD art. 7º, II e V). O dado
  coletado é o mínimo necessário para a finalidade — assinar e provar que
  foi assinado.
- **Retenção:** a trilha de evidências dura enquanto durar o certificado que
  ela sustenta. Ela é append-only por desenho; não há edição nem exclusão
  pela interface, e apagar o pedido apagaria a prova de uma assinatura já
  impressa — o certificado continuaria dizendo “assinado eletronicamente”
  sem dossiê atrás.
- **Direitos do titular:** acesso, correção e eliminação são pedidos à
  organização do evento, que é a controladora dos dados. Eliminação de um
  pedido já assinado implica reemitir ou revogar o certificado; o painel
  oferece revogação do convite, que interrompe a coleta sem apagar o
  histórico do que já aconteceu.

## Retenção e direitos

Certificados ficam disponíveis enquanto o evento existir. Para corrigir o nome ou questionar dados, fale com a organização do evento antes da emissão — ou peça reemissão após emitido. Para exercer direitos LGPD (acesso, correção, eliminação), use os canais do evento.
