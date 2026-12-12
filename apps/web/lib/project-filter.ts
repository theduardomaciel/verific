/**
 * `?evento=` aceita o id do evento ou a URL dele: o convite leva o id, o
 * link do evento leva a URL. Só o id serve para consultar o que ainda pode
 * ser emitido — o resto do app compara com o que já veio.
 */
export const PROJECT_ID_PATTERN =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isProjectId(value: string) {
	return PROJECT_ID_PATTERN.test(value);
}
