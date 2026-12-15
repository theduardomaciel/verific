# Documentação

Três camadas, da mais para a menos importante. Se você chegou agora, leia na ordem da tabela.

## 1. Comece aqui

Instalação, env, banco e servidor local ficam no [README raiz](../README.md). É o único
lugar com o passo a passo de `pnpm install` → `.env` → `db:migrate` → `pnpm dev`, e a
referência completa das variáveis de ambiente.

As regras de contribuição estão em [`.github/CONTRIBUTING.md`](../.github/CONTRIBUTING.md)
(branches, commits, PR).

## 2. Referência — como o app funciona hoje

Leia antes de mexer na área correspondente. Descrevem o comportamento atual, não planos.

| Documento                                                                                  | Quando ler                                                          |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| [`drizzle-queries.md`](./drizzle-queries.md)                                               | antes de escrever qualquer query (`db.query.*`, subquery, `sql`)    |
| [`permissions.md`](./permissions.md)                                                       | permissões da equipe por evento, vagas, fila de espera, overbooking |
| [`email-notifications.md`](./email-notifications.md)                                       | antes de criar ou alterar um tipo de e-mail                         |
| [`image-uploads.md`](./image-uploads.md)                                                   | uploads de imagem e storage S3                                      |
| [`gamification.md`](./gamification.md)                                                     | pontos, ranking público e adesivos                                  |
| [`certificates-signatures-implementation.md`](./certificates-signatures-implementation.md) | arquitetura da assinatura remota e do selo PAdES                    |
| [`signatures-setup.md`](./signatures-setup.md)                                             | para deixar a assinatura de certificados funcionando na sua máquina |
| [`certificates-setup.md`](./certificates-setup.md)                                         | para configurar o módulo de certificados de ponta a ponta           |
| [`certificates-privacy.md`](./certificates-privacy.md)                                     | o que é guardado, por quê, e como responder a pedidos LGPD          |

## 3. Notas diferidas

Decisões de "ainda não vale a pena" que continuam valendo como referência do que falta:

| Documento                                        | Assunto                                             |
| ------------------------------------------------ | --------------------------------------------------- |
| [`font-self-hosting.md`](./font-self-hosting.md) | self-hosting das fontes Google (adiado, com plano)  |
| [`i18n.md`](./i18n.md)                           | buracos de internacionalização (pt-BR fixo por ora) |

## 4. Planos e registros de decisão

Ficam em [`plans/`](./plans/) e existem para **histórico**: descrevem o que foi planejado e
decidido numa iteração. Não são a fonte da verdade do comportamento atual — se um plano e o
código divergirem, o código ganhou, e o documento de referência correspondente deve ser
atualizado.

| Documento                                                                        | O que registra                                    |
| -------------------------------------------------------------------------------- | ------------------------------------------------- |
| [`plans/certificates-plan.md`](./plans/certificates-plan.md)                     | primeira iteração dos certificados                |
| [`plans/certificates-on-demand.md`](./plans/certificates-on-demand.md)           | emissão sob demanda pelo titular                  |
| [`plans/certificates-signatures.md`](./plans/certificates-signatures.md)         | coleta remota de assinatura e selo (implementado) |
| [`plans/certificates-per-event-name.md`](./plans/certificates-per-event-name.md) | nome por evento (`display_name`)                  |
| [`plans/certificates-event-branding.md`](./plans/certificates-event-branding.md) | marca do evento em `/certificados` (revertida)    |

## Testes que precisam de navegador

A maior parte da suíte da web roda em `node`/`jsdom` e não sabe o que é seleção de texto,
foco ou escolha de face pelo motor de fontes. Os arquivos `*.browser.test.tsx` rodam no
Chromium e no Firefox de verdade, à parte:

```bash
pnpm --filter web exec playwright install chromium firefox   # uma vez por máquina
pnpm --filter web test:browser
```

Os dois motores entram porque a seleção de uma palavra não é igual nos dois: o Chromium
inclui o espaço seguinte no duplo clique, o Firefox ancora o início da seleção no fim do
nó anterior. Um bug que só aparecia no Firefox passou por duas correções no Chromium.

Eles ficam de fora do `test` normal (o `vitest.config.mts` os exclui), então a suíte rápida
continua sem depender de navegador instalado. Use quando o comportamento depender de
interação real — foi assim que apareceram os bugs de peso do editor de certificados.

## Como escrever um documento novo

- Decida a camada antes de escolher o nome: referência (o que é), plano (o que foi decidido)
  ou setup (como fazer na máquina).
- Referência e setup ficam na raiz de `docs/`; planos ficam em `docs/plans/`.
- Nomeie pela área, não pela data: `certificates-…`, `email-…`, `plans/…`.
- Diga o **status** nas primeiras linhas (implementado, plano, adiado, revertido) e, quando
  a decisão for discutível, o porquê.
