/**
 * Detecta a recusa do storage por tamanho. S3/Supabase costumam responder
 * 413 e/ou um XML com `EntityTooLarge`; alguns proxies usam 400 com a mesma
 * mensagem, por isso o corpo também é considerado.
 */
export function isPayloadTooLarge(status: number, body: string): boolean {
	return (
		status === 413 ||
		(status === 400 && /EntityTooLarge|exceeded the maximum/i.test(body))
	);
}
