/**
 * Nome comercial de cada peso de fonte.
 *
 * É o nome que aparece nos arquivos das famílias (Poppins SemiBold, Inter
 * Black), e o organizador reconhece o peso melhor pelo nome do que pelo
 * número. Compartilhado entre o seletor do bloco e o do trecho, para os dois
 * chamarem a mesma face pelo mesmo nome.
 */
export const WEIGHT_LABELS: Record<number, string> = {
	100: "Thin",
	200: "ExtraLight",
	300: "Light",
	400: "Regular",
	500: "Medium",
	600: "SemiBold",
	700: "Bold",
	800: "ExtraBold",
	900: "Black",
};

/** `600 · SemiBold`; peso fora da escala fica só com o número. */
export function weightLabel(weight: number): string {
	const name = WEIGHT_LABELS[weight];
	return name ? `${weight} · ${name}` : String(weight);
}
