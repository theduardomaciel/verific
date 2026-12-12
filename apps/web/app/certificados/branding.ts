import { getProject, getProjectById } from "@/lib/data";
import { isProjectId } from "@/lib/project-filter";
import { resolveEventTheme } from "@/lib/theme/resolve";

/**
 * Marca do evento no certificado do titular: o que a página precisa para
 * parecer a página do evento sem carregar capa, navegação e rodapé dele.
 *
 * O tema é o mesmo `resolveEventTheme` do layout do evento, então
 * `--primary`, `--secondary`, `--ring` e os `--ev-*` chegam aos componentes
 * daqui (botão de emitir, links, abas) já com o contraste calculado no
 * servidor. As fontes ficam de fora: exigiriam carregar o CSS das fontes do
 * evento só para esta página.
 */
export interface EventBranding {
	name: string;
	logo: EventLogoAsset | null;
	/** Variante escura; sem ela o logo claro vale nos dois modos. */
	darkLogo: EventLogoAsset | null;
	cssVars: Record<string, string>;
}

export interface EventLogoAsset {
	url: string;
	width: number;
	height: number;
}

const LOGO_FALLBACK = { width: 150, height: 28 };

/** Logo quadrado guarda só o lado (sempre 1:1). */
function dimsOf(
	width: number | null | undefined,
	height: number | null | undefined,
	fallbackWidth: number | null | undefined,
	fallbackHeight: number | null | undefined,
) {
	const w = width || fallbackWidth;
	const h = height || fallbackHeight;
	return w && h ? { width: w, height: h } : LOGO_FALLBACK;
}

/** Logo do evento, pela mesma escolha do cabeçalho dele: o grande vence. */
function logoOf(project: {
	logoUrl: string | null;
	logoDarkUrl: string | null;
	logoSide: number | null;
	logoDarkSide: number | null;
	largeLogoUrl: string | null;
	largeLogoWidth: number | null;
	largeLogoHeight: number | null;
	largeLogoDarkUrl: string | null;
	largeLogoDarkWidth: number | null;
	largeLogoDarkHeight: number | null;
}) {
	const lightUrl = project.largeLogoUrl || project.logoUrl;
	const light = lightUrl
		? {
				url: lightUrl,
				...dimsOf(
					project.largeLogoUrl
						? project.largeLogoWidth
						: project.logoSide,
					project.largeLogoUrl
						? project.largeLogoHeight
						: project.logoSide,
					null,
					null,
				),
			}
		: null;

	const darkUrl = project.largeLogoDarkUrl || project.logoDarkUrl;
	const dark = darkUrl
		? {
				url: darkUrl,
				...dimsOf(
					project.largeLogoDarkUrl
						? project.largeLogoDarkWidth
						: project.logoDarkSide,
					project.largeLogoDarkUrl
						? project.largeLogoDarkHeight
						: project.logoDarkSide,
					light?.width,
					light?.height,
				),
			}
		: null;

	return { light, dark };
}

/**
 * `?evento=` pode chegar como id (convite) ou URL: qualquer um dos dois
 * resolve o evento. Sem projeto — id antigo, URL trocada — a página segue
 * sem marca, no lugar de derrubar a lista.
 */
export async function loadEventBranding(
	filter: string,
): Promise<EventBranding | null> {
	const result = isProjectId(filter)
		? await getProjectById(filter)
		: await getProject(filter);

	if (!result?.project) return null;

	const { project } = result;
	const { cssVars } = resolveEventTheme({
		theme: (project as { theme?: unknown }).theme,
		primaryColor: project.primaryColor,
		secondaryColor: project.secondaryColor,
	});
	const { light, dark } = logoOf(project);

	return { name: project.name, logo: light, darkLogo: dark, cssVars };
}
