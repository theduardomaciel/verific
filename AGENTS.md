<!-- BEGIN:turborepo-agent-rules -->

# This is NOT the Turborepo you know

Turborepo configuration, task behavior, and CLI commands can vary between installed versions and may differ from your training data. Resolve the `turbo` package from this file's directory or relevant workspace; in monorepos, it may not be visible from the repository root. For example, run `node -p "require.resolve('turbo/package.json')"` from a workspace that depends on `turbo`.

Read `docs/README.md` inside that installed package first, then read the relevant pages from its `docs/` directory before changing Turborepo configuration or commands. Heed deprecation notices. These bundled docs match the installed package version and are available without network access.

This block is written and re-added by `turbo` before repository-scoped commands when an AI agent is detected. In the Turborepo source repository, its template is defined in `crates/turborepo-cli/src/cli/agent_guidance.rs`. Removing the managed block while updates are enabled means a later qualifying invocation will add it again. Set `"agentGuidance": false` in the root `turbo.json` or `turbo.jsonc` to opt out; this does not remove an existing block. Keep the block committed with your work to avoid an uncommitted change on the next agent invocation.
<!-- END:turborepo-agent-rules -->

## UI components

Before writing a new UI control, search the existing shadcn/ui primitives under `apps/web/components/ui` and use a suitable one. If none fits, check the current shadcn registry/docs for a component that does before inventing a one-off. Keep spacing, radius, states, and interaction patterns consistent with the existing primitives (Button, Select, Popover, Command, Drawer, ...).

Avoid native widgets such as `datalist` for app UI. Prefer the project's Popover/Command patterns so suggestions, filters, and menus look and behave like the rest of the app.

## Field help copy

A control's title carries the field's explanation, not a paragraph under the control. Use
`LabelWithTip` (`apps/web/components/ui/label-with-tip.tsx`) so the sentence opens in an
`InfoTip` beside the label: the form stays short, the label stays scannable, and the text
is still reachable by keyboard and on mobile (the tip opens as a dialog there).

- Put the "why/what it covers" in the tip, keep the label short: `LabelWithTip tip=...`.
- Use a visible paragraph only when the text must be read before acting: warnings,
  destructive consequences, or something that changes what the organizer should do next.
- Write for the organizer, never for the machine. Drop copy that only reports an internal
  default or implementation detail ("Desativado por padrão", "Nenhum por padrão", "O
  backend...", stack or field names). If a default matters, say what it does to the event,
  not that it is the default.

## Tests

Write tests for the parts of the app that are complex and prone to break — where a silent
mistake ships wrong data or a wrong document to a participant. In this codebase that means
certificate workload and eligibility rules (`packages/api/certificates`), PDF layout and
text measurement, signature placement, pagination/filtering math, permissions and the
signing/notification flows.

Do not add tests for components and sections that are mostly markup or trivial wiring:
a table row, a select that pipes a value into a query, a card that renders a prop. Those
tests assert what the JSX says, break on every label change and slow down the build and
the suite without catching anything real. If a screen only earns coverage through its
logic, extract that logic and test it instead of the screen.

Before adding a file, check whether the behavior is already covered next to it. Keep the
default suite (`pnpm test`) free of browser and database dependencies; interactive
behavior belongs in `*.browser.test.tsx` (see `docs/README.md`), and tests that need slow
setup should justify their cost.
