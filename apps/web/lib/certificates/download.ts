/**
 * Nome do arquivo a partir do `Content-Disposition` da resposta. A rota usa
 * `attachment; filename="certificado-<evento>-<titular>.pdf"`.
 */
function fileNameFrom(response: Response): string {
	const header = response.headers.get("Content-Disposition") ?? "";
	const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(header);
	const name = match?.[1];
	if (!name) return "certificado.pdf";
	try {
		return decodeURIComponent(name);
	} catch {
		return name;
	}
}

/**
 * Baixa o PDF de um certificado sem sair da página.
 *
 * Um `<a href="/api/...">` cru navega para a rota: quando ela responde erro
 * (sessão vencida, certificado revogado, PDF ainda sendo gerado) o navegador
 * troca a aplicação por um JSON cru. Aqui a resposta é lida como blob e a
 * mensagem do servidor chega como `Error`, para a tela decidir como mostrar.
 */
export async function downloadCertificatePdf(certificateId: string) {
	const response = await fetch(`/api/certificates/${certificateId}/pdf`);

	if (!response.ok) {
		const body = (await response.json().catch(() => null)) as {
			error?: string;
		} | null;
		throw new Error(
			body?.error ??
				(response.status === 401
					? "Sessão expirada. Entre novamente para baixar."
					: "Não foi possível baixar o certificado."),
		);
	}

	const blob = await response.blob();
	const url = URL.createObjectURL(blob);
	const link = document.createElement("a");
	link.href = url;
	link.download = fileNameFrom(response);
	document.body.appendChild(link);
	link.click();
	link.remove();
	URL.revokeObjectURL(url);
}
