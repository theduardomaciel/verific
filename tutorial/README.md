# Tutorial de emissão de certificados

Material pronto para enviar a participantes: um e-mail em português com o passo a passo e
oito GIFs curtos gravados na aplicação real, mais um vídeo vertical (celular) com a moldura
de aparelho para divulgação.

Nada aqui é mock: os quadros vêm de uma execução automatizada do fluxo de emissão
(Playwright) contra o servidor local, com dados fictícios criados para a demonstração.

## Conteúdo

| Arquivo                                  | O que é                                                                          |
| ---------------------------------------- | -------------------------------------------------------------------------------- |
| `email.md`                               | Rascunho do e-mail, com cada instrução associada ao seu GIF                      |
| `gifs/01…08-*.gif`                       | Demonstrações por etapa (1200 px de largura)                                     |
| `video/tutorial-certificados-mobile.mp4` | Vídeo vertical 1080×1920 com a interface no celular e moldura de aparelho        |
| `exemplo-certificado.pdf`                | PDF emitido na demonstração, para conferência                                    |
| `scripts/`                               | Automação: dados de demonstração, gravação, corte dos GIFs, moldura e composição |

### Os GIFs

| Arquivo                         | Etapa                                        | Duração | Tamanho |
| ------------------------------- | -------------------------------------------- | ------- | ------- |
| `01-entrar.gif`                 | Tela de entrada (Continuar com Google)       | 4,8 s   | 0,7 MB  |
| `02-abrir-certificados.gif`     | Abrir a página de certificados do evento     | 3,6 s   | 1,1 MB  |
| `03-escolher-o-certificado.gif` | Escolher “Total do evento” e aceitar o aviso | 4,8 s   | 1,1 MB  |
| `04-conferir-os-dados.gif`      | Conferir nome/CPF e revisar                  | 12,4 s  | 2,8 MB  |
| `05-emitir-o-certificado.gif`   | Emitir, com a janela de sucesso e o código   | 6,8 s   | 2,6 MB  |
| `06-baixar-o-pdf.gif`           | Baixar o PDF                                 | 2,2 s   | 1,6 MB  |
| `07-seus-certificados.gif`      | Lista “Seus certificados” e botão PDF        | 5,2 s   | 1,4 MB  |
| `08-validar.gif`                | Verificação pública pelo código              | 3,0 s   | 0,8 MB  |

Total: ~12 MB. Todos têm 1200 px de largura e 8–12 fps; os passos 5 e 6 usam paleta de 64
cores e dithering desligado porque o confete é caro em GIF.

## Como o material foi produzido

1. **Investigação** — o fluxo sob demanda vive em `/certificados/<evento>` (abas _Emitir_ e
   _Seus certificados_), com a emissão em `packages/api/certificates/self-issue.ts`, a
   conferência de dados em `confirm-data-dialog.tsx` e o sucesso em
   `certificate-issued-dialog.tsx`. Os textos do e-mail saem desses componentes.
2. **Ambiente de demonstração** — `scripts/setup-demo.mjs` cria, **só no banco de
   desenvolvimento**, um evento fictício (`tutorial-certificados-<sufixo>`), duas
   atividades, um formulário publicado, o modelo de certificado, a participante fictícia
   _Mariana Alves de Souza_ com presenças e check-ins, e uma sessão de login. As regras do
   evento são de emissão sob demanda, sem exigência de assinatura, com sobreposição
   bloqueada (é o que produz o aviso da etapa 3).
3. **Gravação** — `scripts/record.mjs` conduz o navegador com movimentos suavizados, cursor
   próprio, anel de clique e o indicador de desenvolvimento do Next escondido. Grava um
   vídeo contínuo e anota os tempos de cada etapa em `raw/segments.json`.
4. **Corte** — `scripts/convert.mjs` fatia o vídeo nos GIFs com paleta por etapa.
5. **Vídeo vertical** — `scripts/record-mobile.mjs` repete o fluxo em 390×844 (layout de
   celular); `scripts/frame.mjs` desenha a moldura do aparelho e `scripts/compose.mjs`
   encaixa a gravação na tela.

## Reproduzindo

Pré-requisitos: Node 22+, pnpm, `ffmpeg` no PATH e os navegadores do Playwright
(`pnpm --filter web exec playwright install chromium`). O `.env` de `apps/web` e
`packages/drizzle` precisa estar configurado (o `.env` de desenvolvimento do projeto já
serve).

```bash
# 1. servidor local
pnpm --filter web dev          # http://localhost:3000

# 2. dados de demonstração (grava a sessão em tutorial/raw/demo-session.json
#    e imprime o link da página de certificados do evento fictício)
node tutorial/scripts/setup-demo.mjs

# 3. gravação (desktop) — 01, 02–05 num vídeo contínuo, e a verificação
node tutorial/scripts/record.mjs

# 4. GIFs
node tutorial/scripts/convert.mjs

# 5. vídeo vertical: grave o fluxo no celular, gere a moldura e componha
node tutorial/scripts/setup-demo.mjs
node tutorial/scripts/record-mobile.mjs
node tutorial/scripts/frame.mjs
node tutorial/scripts/compose.mjs

# 6. remover os dados de demonstração do banco
node tutorial/scripts/cleanup-demo.mjs
```

Saídas em `tutorial/raw/` (vídeos, logs, quadros) e nos destinos finais `gifs/` e `video/`.
`raw/` é ignorado pelo git.

### Ajustes que podem ser necessários

- **Tempos dos cortes**: `convert.mjs` usa faixas fixas (em segundos) do vídeo. Se o layout
  ou o tempo de carregamento mudar, confira `raw/segments.json` e ajuste as faixas — é a
  única parte "manual" do processo.
- **Slug do evento**: cada execução de `setup-demo.mjs` cria um slug novo
  (`tutorial-certificados-xxxx`), porque a página do evento é cacheada por URL (Cache
  Components) e reaproveitar o slug deixaria o cache apontando para um projeto apagado.
- **Texto do e-mail**: troque `{{primeiro_nome}}`, `{{link_da_pagina_de_certificados}}`,
  `{{link_de_validacao}}` e o nome do evento pelos dados reais no disparo. Os GIFs mostram
  o evento fictício.

## Enviando o e-mail

- **GIFs como anexo inline (CID)** funcionam nos principais clientes (Gmail, Outlook,
  Apple Mail). No HTML, cada `<img>` aponta para `cid:` do anexo correspondente. É o
  caminho mais confiável para animação.
- **Hospedados** (S3/CDN, com URLs `https`) também funcionam, mas o Gmail passa imagens
  por proxy: o primeiro quadro pode demorar a carregar. Mantenha o texto ao lado de cada
  imagem — ele já está escrito para ser compreensível sem a animação.
- O `email.md` referencia `gifs/…` para pré-visualização; ao montar o HTML, troque por
  `cid:` ou pelas URLs finais.
- Tamanho: ~11 MB no total. Se o disparo tiver limite menor, remova o passo 5 (o maior) e
  mantenha o texto — ou reexporte esse GIF com `--only=05` e `fps` mais baixo.

## Decisões e limitações

- **Login**: o app autentica só por Google, então a automação entra com uma sessão criada
  direto no banco (cookie assinado no formato do better-auth). O GIF 1 mostra a tela real de
  entrada; o clique no Google não é automatizado porque sairia do domínio da aplicação.
- **Servidor de desenvolvimento**: as gravações rodam em `next dev`. Um `next build`
  produziria a mesma tela sem o selo de desenvolvimento, mas muda duas regras do produto
  (o portão de arquivamento passa a ser obrigatório e o PDF exige a identidade de
  assinatura). Para o tutorial, `dev` com o indicador oculto por CSS é fiel ao que o
  participante vê e evita alterar configuração do repositório.
- **Download**: no Chromium headless não existe a barra de downloads do navegador, então o
  GIF 6 mostra o clique e o estado “Baixando…” — o texto do e-mail explica onde o arquivo
  aparece (pasta _Downloads_). Em uma gravação manual (OBS/ScreenToGif) esse detalhe aparece.
- **Vídeo vertical**: a gravação de vídeo do Playwright ignora o `deviceScaleFactor` e
  grava 1:1 em CSS px (390×844). O vídeo é ampliado para 704×1514 com Lanczos + nitidez
  leve: fica legível, mas um pouco mais suave que os GIFs, que foram gravados em 1440×900.
- **Zoom automático**: não foi aplicado. O foco vem do cursor maior, do anel de clique e do
  recorte justo da janela; um zoom programático exigiria uma etapa de edição por quadro e
  deixaria o texto instável em telas pequenas.

## Se o app mudar

Os seletores e os textos usados na automação estão em `record.mjs` e `record-mobile.mjs`
(`text=Emitir`, `#confirm-holder-name`, `button:has-text("Baixar PDF")`…). Ao mudar rótulos
ou o fluxo, ajuste esses pontos, regrave e reconfira os tempos em `convert.mjs`.
