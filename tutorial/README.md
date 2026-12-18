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
| `email-secomp.html`                      | Versão HTML da SECOMP 26, sem GIFs, pronta para colar na janela do Gmail         |
| `email-certificados-21-12.html`          | Aviso curto de "sai na segunda (21/12)": banner, data e rodapé, sem tutorial     |
| `gifs/01…10-*.gif`                       | Demonstrações por etapa (1200 px de largura)                                     |
| `video/tutorial-certificados-mobile.mp4` | Vídeo vertical 1080×1920, 36 s, com a interface no celular e moldura de aparelho |
| `exemplo-certificado.pdf`                | PDF emitido na demonstração, para conferência                                    |
| `scripts/`                               | Automação: dados de demonstração, gravação, corte dos GIFs, moldura e composição |

### Os GIFs

| Arquivo                         | Etapa                                                  | Duração | Tamanho |
| ------------------------------- | ------------------------------------------------------ | ------- | ------- |
| `01-entrar.gif`                 | Tela de entrada (Continuar com Google)                 | 2,9 s   | 0,45 MB |
| `02-abrir-certificados.gif`     | Abrir a página do evento e passar pelas duas abas      | 4,7 s   | 0,75 MB |
| `03-escolher-o-certificado.gif` | Escolher “Total do evento” e aceitar o aviso           | 6,7 s   | 2,03 MB |
| `04-certificados-separados.gif` | Escolher presença ou atividade em “Partes do evento”   | 12,2 s  | 1,63 MB |
| `05-escolha-sem-volta.gif`      | O total fica indisponível depois de emitir um separado | 2,2 s   | 0,36 MB |
| `06-conferir-os-dados.gif`      | Conferir nome/CPF e revisar                            | 12,6 s  | 2,47 MB |
| `07-emitir-o-certificado.gif`   | Emitir, com a janela de sucesso e o código             | 5,9 s   | 1,52 MB |
| `08-baixar-o-pdf.gif`           | Cursor no “Baixar PDF”, clique e o arquivo salvo       | 5,6 s   | 1,97 MB |
| `09-seus-certificados.gif`      | Lista “Seus certificados” e botão PDF                  | 3,7 s   | 0,53 MB |
| `10-validar.gif`                | Verificação pública pelo código                        | 3,3 s   | 0,68 MB |

Total: ~12,4 MB. Todos têm 1200 px de largura e 8–12 fps; os passos com mais movimento
(4, 6, 7 e 8) usam paleta menor e, em parte, dithering desligado, porque o confete e a
digitação custam caro em GIF.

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
4. **Corte** — `scripts/convert.mjs` fatia os vídeos nos GIFs com paleta por etapa.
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
- O `email-secomp.html` é a variante enxuta, sem GIFs: uma tabela com estilos inline (é o
  que sobrevive à colagem no Gmail) e três imagens publicadas — o banner
  `email/secomp_header-email.png` e as duas marcas do rodapé, `logo_blue.png` e
  `email/secomp-logo.png`. Troque `{{primeiro_nome}}` no disparo (ou apague e deixe "Olá!").
- O `email-certificados-21-12.html` é o aviso curto, também sem GIFs, com o banner
  `email/secomp_header-aviso-2.png` no topo e a marca da SECOMP no rodapé. O texto é igual
  para todos, então ele já cumprimenta com "Olá!".
- Tamanho: ~12,4 MB no total. Se o disparo tiver limite menor, remova o passo 6 (o maior) e
  mantenha o texto — ou reexporte com `--only=06` e `fps` mais baixo.

### Disparo manual pelo Gmail (lista de inscritos)

O aviso de 21/12 sai pelo e-mail oficial da SECOMP, para todos os inscritos, em Cco. São
três passos.

**1. Exportar os e-mails.** O script lê os participantes do evento e grava um CSV
(`nome,email,inscrito_em`). Ele só lê: não altera nada.

```bash
# desenvolvimento (o slug aparece na URL do evento)
pnpm --filter @verific/api export:participant-emails -- --project=secomp --emails

# produção — é o que vale para o disparo de verdade
pnpm --filter @verific/api export:participant-emails -- --project=secomp --prod --emails
```

`--project` aceita id, slug exato ou um trecho do slug/nome; se casar com mais de um evento,
o script lista os candidatos em vez de escolher sozinho. O resumo mostra inscritos, e-mails
únicos, repetidos e inválidos — se os números não baterem, confira na tela de participantes
antes de disparar. Com `--emails`, os endereços saem um por linha, prontos para o Cco;
`--out=arquivo.csv` muda o destino do CSV (o padrão é o diretório atual, e o `.gitignore`
mantém o arquivo fora do repositório).

**2. Montar o e-mail.** O corpo é o `email-certificados-21-12.html`: abra no navegador,
selecione tudo, copie e cole na composição do Gmail (é uma tabela com estilos inline, que é
o que a colagem preserva). Os `<img>` apontam para as URLs publicadas
(`https://verific.app.br/email/…`, com o verifIC em `https://verific.app.br/logo_blue.png`),
então elas precisam estar no ar antes do disparo — caminho relativo não sobrevive à colagem
no Gmail.

**3. Enviar em Cco.** Em "Para", o endereço oficial da SECOMP; em "Cco", a lista exportada.
Como o texto é o mesmo para todos, não use `{{nome}}` — o arquivo já cumprimenta com "Olá!".

- **Limite do Gmail:** uma mensagem para muitas centenas de destinatários pode ser barrada
  por volume. Divida a lista em lotes (uns 200 a 400 por envio), mande de hora em hora e
  confira os limites atuais da conta Workspace antes do disparo.
- **Cco, nunca Cc:** em Cc a lista inteira apareceria para todo mundo.
- **O CSV é dado pessoal:** não anexe, não suba para o Drive compartilhado e apague depois do
  envio.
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
- **Zoom automático**: não foi aplicado. O foco vem do cursor maior, do pulso de clique, do
  anel e do recorte justo da janela; um zoom programático exigiria uma etapa de edição por
  quadro e deixaria o texto instável em telas pequenas.

## Se o app mudar

Os seletores e os textos usados na automação estão em `record.mjs` e `record-mobile.mjs`
(`text=Partes do evento`, `#confirm-holder-name`, `button:has-text("Baixar PDF")`, as abas
por `getByRole("tab")`…). Ao mudar rótulos ou o fluxo, ajuste esses pontos, regrave e
reconfira os tempos em `convert.mjs`.
