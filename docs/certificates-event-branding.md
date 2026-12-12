# Marca do evento em /certificados — revertida

Status: **revertida**. A tela do titular mostrou o logo do evento e aplicou o tema dele ao
conteúdo por uma rodada; saiu antes de o desenho da tela fechar.
Owner: Edu.

## Onde está o código

- Implementação: commit `49e5f026` — `feat(certificates): brand the holder page with the event's own theme`.
- Remoção: o commit que apaga `apps/web/app/certificados/branding.ts`
  (`git log --diff-filter=D --oneline -- apps/web/app/certificados/branding.ts`).

Para ver o que existia:

```bash
git show 49e5f026
```

Para trazer de volta, revertendo a remoção:

```bash
git revert <hash do commit que apaga branding.ts>
```

## O que aquela rodada fazia

| Peça                                      | Papel                                                                                                 |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `apps/web/app/certificados/branding.ts`   | `loadEventBranding(filter)` → `{ name, logo, darkLogo, cssVars }`                                     |
| `apps/web/lib/data.ts` → `getProjectById` | leitura cacheada (`"use cache"` + `projectCacheTag`) do projeto pelo id; `getProject` já cobria a URL |
| `apps/web/lib/project-filter.ts`          | `isProjectId` — `?evento=` aceita o id do convite ou a URL do evento                                  |
| `apps/web/app/certificados/page.tsx`      | resolvia a marca dentro do `<Suspense>` existente e passava `branding` adiante                        |
| `apps/web/app/certificados/content.tsx`   | `cssVars` no `<main>`, logo ao lado do título e nome do evento                                        |

O tema vinha do mesmo `resolveEventTheme` do layout público: `--primary`, `--secondary` e `--ring`
chegavam aos botões, links e anéis de foco, com o contraste calculado no servidor. As fontes do
evento ficaram de fora de propósito — exigiriam carregar o CSS delas só para esta página. Diálogos
e toasts continuariam com as cores globais de qualquer forma: eles renderizam em `document.body`
(só `EventThemeSync`, usado na página do evento, alcança esses portais).

## O que ficou

- O **nome do evento** no título continua: vem de `getMyCertificateOffer` (commit `ff0f343a`),
  e não do branding.
- Nada mais da marca: sem logo, sem cores próprias.
