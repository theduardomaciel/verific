/**
 * Origem do acesso, para a trilha de evidências da assinatura.
 *
 * O IP vem de `x-forwarded-for` porque a aplicação roda atrás de proxy. O
 * **primeiro** item da lista é o cliente e o resto é a cadeia de proxies — é o
 * que dá para usar; um proxy mal comportado pode forjar o primeiro item, e é
 * por isso que o IP é evidência registrada, não autorização. Quem decide é o
 * código por e-mail.
 */

export interface RequestMeta {
	ip: string | null;
	userAgent: string | null;
}

const MAX_UA_LENGTH = 512;

export function clientRequestMeta(headers: Headers): RequestMeta {
	const forwarded = headers.get("x-forwarded-for");
	const ip =
		forwarded?.split(",")[0]?.trim() ||
		headers.get("x-real-ip")?.trim() ||
		null;
	const userAgent =
		headers.get("user-agent")?.slice(0, MAX_UA_LENGTH) ?? null;
	return { ip: ip || null, userAgent };
}
