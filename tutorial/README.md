# Tutorial de emissão de certificados

Material pronto para enviar a participantes: um e-mail em português com o passo a passo e
dez GIFs curtos gravados na aplicação real, mais um vídeo vertical (celular) com a moldura
de aparelho para divulgação.

O tutorial cobre os **dois caminhos** de emissão que a página oferece — o documento agregado
(total do evento) e os certificados separados (presença + um por atividade) — e o aviso de
que a escolha não pode ser desfeita depois de emitir.

Nada aqui é mock: os quadros vêm de uma execução automatizada do fluxo de emissão
(Playwright) contra o servidor local, com dados fictícios criados para a demonstração.

## Conteúdo

| Arquivo                                  | O que é                                                                          |
| ---------------------------------------- | -------------------------------------------------------------------------------- |
| `email.md`                               | Rascunho do e-mail, com cada instrução associada ao seu GIF                      |
| `gifs/01…10-*.gif`                       | Demonstrações por etapa (1200 px de largura)                                     |
| `video/tutorial-certificados-mobile.mp4` | Vídeo vertical 1080×1920, 36 s, com a interface no celular e moldura de aparelho |
| `exemplo-certificado.pdf`                | PDF emitido na demonstração, para conferência                                    |
| `scripts/`                               | Automação: dados de demonstração, gravação, corte dos GIFs, moldura e composição |

### Os GIFs

| Arquivo                         | Etapa                                                  | Duração | Tamanho |
| ------------------------------- | ------------------------------------------------------ | ------- | ------- |
| `01-entrar.gif`                 | Tela de entrada (Continuar com Google)                 | 2,9 s   | 0,80 MB |
| `02-abrir-certificados.gif`     | Abrir a página do evento e passar pelas duas abas      | 4,7 s   | 0,75 MB |
| `03-escolher-o-certificado.gif` | Escolher “Total do evento” e aceitar o aviso           | 6,7 s   | 1,63 MB |
| `04-certificados-separados.gif` | Escolher presença ou atividade em “Partes do evento”   | 12,2 s  | 1,63 MB |
| `05-escolha-sem-volta.gif`      | O total fica indisponível depois de emitir um separado | 2,2 s   | 0,36 MB |
| `06-conferir-os-dados.gif`      | Conferir nome/CPF e revisar                            | 12,6 s  | 2,47 MB |
| `07-emitir-o-certificado.gif`   | Emitir, com a janela de sucesso e o código             | 5,9 s   | 2,29 MB |
| `08-baixar-o-pdf.gif`           | Cursor no “Baixar PDF”, clique e o arquivo salvo       | 5,6 s   | 2,66 MB |
| `09-seus-certificados.gif`      | Lista “Seus certificados” e botão PDF                  | 3,7 s   | 0,53 MB |
| `10-validar.gif`                | Verificação pública pelo código                        | 3,3 s   | 0,68 MB |

Total: ~13,8 MB. Todos têm 1200 px de largura e 8–12 fps. Os passos 1, 3, 7 e 8 têm zoom
suave em volta do botão ou da janela que importa; como o zoom mexe no quadro inteiro, eles
rodam a 8 fps e usam paleta menor (o confete é caro em GIF).

## Como o material foi produzido

1. **Investigação** — o fluxo sob demanda vive em `/certificados/<evento>` (abas _Emitir_ e
   _Seus certificados_), com a emissão em `packages/api/certificates/self-issue.ts` e o
   "cardápio" do titular em `holder-offer.ts`. Quem define o fechamento de um caminho pelo
   outro é `overlapPolicy: "block"` + `exclusivityReason` em `candidates.ts`, com os textos
   que aparecem na tela (“Já possui outro documento deste evento.”, “Já possui o total do
   evento.”). Os textos do e-mail saem desses componentes.
2. **Ambiente de demonstração** — `scripts/setup-demo.mjs` cria, **só no banco de
   desenvolvimento**, um evento fictício (`tutorial-certificados-<sufixo>`), duas
   atividades, um formulário publicado, o modelo de certificado, a participante fictícia
   _Mariana Alves de Souza_ com presenças e check-ins, e uma sessão de login. As regras do
   evento são de emissão sob demanda, sem exigência de assinatura, com sobreposição
   bloqueada (é o que produz o aviso da etapa 3) e escopos de evento, presença e atividade
   todos visíveis. O formulário copiado é enxugado para o cenário: a restrição alimentar
   fica de fora e a dica do CPF sai, porque nada disso aparece no certificado.
3. **Gravação** — `scripts/record.mjs` conduz o navegador com movimentos suavizados, cursor
   próprio, pulso de escala no clique, anel de clique e o indicador de desenvolvimento do
   Next escondido. Grava dois vídeos contínuos: os certificados separados (`03-partes`) e o
   documento agregado (`02-05-fluxo`), nesta ordem. Entre eles, `scripts/reset-demo.mjs`
   devolve o titular ao estado inicial (sem documentos, CPF em branco), porque cada caminho
   fecha o outro. Os tempos de cada etapa ficam em `raw/segments.json`.
4. **Corte** — `scripts/convert.mjs` fatia os vídeos nos GIFs com paleta por etapa e aplica
   o zoom de cada passo (entra, segura e volta ao plano aberto, sem corte seco).
5. **Vídeo vertical** — `scripts/record-mobile.mjs` repete o fluxo em 390×844 (layout de
   celular), passando pelas partes do evento antes de escolher o total. A rolagem é animada
   dentro da própria página (`requestAnimationFrame`) e só acontece quando o alvo sai da
   faixa confortável da tela; `scripts/frame.mjs` desenha a moldura e a máscara de cantos e
   `scripts/compose.mjs` encaixa a gravação na tela.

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

# 3. gravação (desktop) — separados, reset, agregado e a verificação
node tutorial/scripts/record.mjs

# 4. GIFs
node tutorial/scripts/convert.mjs

# 5. vídeo vertical: grava o fluxo no celular, gera a moldura e compõe
node tutorial/scripts/record-mobile.mjs     # já reseta o titular no início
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
- **Recorte do vídeo vertical**: `compose.mjs` corta a partir de `TRIM_START` e dura
  `DURATION`; os dois vêm dos tempos impressos por `record-mobile.mjs`.
- **Slug do evento**: cada execução de `setup-demo.mjs` cria um slug novo
  (`tutorial-certificados-xxxx`), porque a página do evento é cacheada por URL (Cache
  Components) e reaproveitar o slug deixaria o cache apontando para um projeto apagado.
- **Estado limpo entre gravações**: `reset-demo.mjs` apaga os documentos do titular
  fictício naquele evento e o CPF que a conferência gravou. Rode-o se for regravar só um
  dos caminhos.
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
- Tamanho: ~13,8 MB no total. Se o disparo tiver limite menor, remova o passo 6 (o maior) e
  mantenha o texto — ou reexporte com `--only=06` e `fps` mais baixo.
- O vídeo vertical (3,8 MB) é material de divulgação em redes/mensageiros, não anexo do
  e-mail.

## Decisões e limitações

- **Login**: o app autentica só por Google, então a automação entra com uma sessão criada
  direto no banco (cookie assinado no formato do better-auth). O GIF 1 mostra a tela real de
  entrada; o clique no Google não é automatizado porque sairia do domínio da aplicação.
- **Dois caminhos, uma pessoa**: o mesmo titular grava os dois caminhos, para o tutorial não
  parecer falar de duas pessoas diferentes. Como emitir um fecha o outro, o gravador limpa
  os documentos entre as duas gravações.
- **Cantos do vídeo vertical**: a gravação é retangular e a tela do aparelho não. `frame.mjs`
  gera `raw/screen-mask.png` (retângulo arredondado) e `compose.mjs` usa a máscara como alfa
  da gravação (`alphamerge`), então nada vaza para fora da moldura.
- **Moldura única**: a carcaça do plano de fundo é a única borda do aparelho; o raio da tela
  (52) mais a borda (18) dão o raio do corpo (70), então as curvas ficam concêntricas — sem
  um segundo anel por dentro.
- **Servidor de desenvolvimento**: as gravações rodam em `next dev`. Um `next build`
  produziria a mesma tela sem o selo de desenvolvimento, mas muda duas regras do produto
  (o portão de arquivamento passa a ser obrigatório e o PDF exige a identidade de
  assinatura). Para o tutorial, `dev` com o indicador oculto por CSS é fiel ao que o
  participante vê e evita alterar configuração do repositório.
- **Correção feita junto**: o aviso de fechamento (“Este certificado cobre toda a sua carga
  horária…”) e a caixa de ciência continuavam na tela depois que o total já tinha sido
  emitido. Agora eles só aparecem enquanto o total pode ser emitido
  (`issue-certificate-card.tsx`, com teste em `issue-certificate-card.test.tsx`).
- **Download**: no Chromium headless não existe a barra de downloads do navegador, então o
  GIF 8 mostra o clique e o estado “Baixando…” — o texto do e-mail explica onde o arquivo
  aparece (pasta _Downloads_). Em uma gravação manual (OBS/ScreenToGif) esse detalhe aparece.
- **Vídeo vertical**: a gravação de vídeo do Playwright ignora o `deviceScaleFactor` e grava
  1:1 em CSS px (390×844). O vídeo é ampliado para 704×1514 com Lanczos + nitidez leve: fica
  legível, mas um pouco mais suave que os GIFs, que foram gravados em 1440×900.
- **Zoom**: os GIFs têm zoom suave (`zoompan`) em volta do botão ou da janela de cada passo —
  o foco vai de `fx`/`fy` (frações do quadro) e volta ao plano aberto no fim, então não há
  corte seco entre o zoom e o quadro inteiro. O vídeo vertical fica sem zoom de propósito: a
  moldura do aparelho é fixa e ampliar o conteúdo dentro dela amaciaria o texto, que já vem
  de uma gravação de 390 px de largura.

## Se o app mudar

Os seletores e os textos usados na automação estão em `record.mjs` e `record-mobile.mjs`
(`text=Partes do evento`, `#confirm-holder-name`, `button:has-text("Baixar PDF")`, as abas
por `getByRole("tab")`…). Ao mudar rótulos ou o fluxo, ajuste esses pontos, regrave e
reconfira os tempos em `convert.mjs`.
