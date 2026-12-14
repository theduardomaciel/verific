/**
 * Rótulos do método de autenticação.
 *
 * Vive fora do registry de notificações porque três lugares precisam do mesmo
 * texto: o e-mail de "assinatura registrada", o bloco impresso no certificado e
 * a página de verificação. Se cada um escrevesse o seu, o mesmo pedido
 * apareceria como "código por e-mail" num lugar e "OTP" noutro.
 */
export function authMethodLabel(method: string | null | undefined): string {
	if (method === "email_otp") return "Código por e-mail";
	if (method === "sms_otp") return "Código por SMS";
	if (method === "icp_brasil") return "Certificado digital ICP-Brasil";
	return "Assinatura eletrônica";
}

/** Versão curta, para caber no rodapé do bloco de assinatura do PDF. */
export function authMethodShortLabel(
	method: string | null | undefined,
): string {
	if (method === "email_otp") return "Código por e-mail";
	if (method === "sms_otp") return "Código por SMS";
	if (method === "icp_brasil") return "ICP-Brasil";
	return "Assinatura eletrônica";
}
