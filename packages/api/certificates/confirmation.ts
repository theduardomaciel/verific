/**
 * O que o titular pode corrigir na conferência antes de emitir o certificado.
 *
 * A organização escolhe as perguntas no cartão de certificados do evento
 * (`confirmation.editableFieldKeys`). O que não estiver na lista é mostrado só
 * para leitura: o nome e o formulário impressos são os da inscrição, e a
 * conferência existe para o titular ver o que vai sair no PDF, não para
 * reescrever a inscrição inteira.
 *
 * Pergunta ainda sem resposta é sempre preenchível, mesmo fora da lista. É o
 * caso do campo obrigatório criado depois da inscrição: a conferência é o
 * único lugar onde ele pode ser respondido, e travá-lo bloquearia a emissão de
 * todo mundo.
 */
export function canCorrectInConfirmation(input: {
	key: string;
	isVisible: boolean;
	answered: boolean;
	/** Chaves liberadas pela organização; vazio = só leitura. */
	editableFieldKeys: readonly string[];
}): boolean {
	if (!input.isVisible) return false;
	if (!input.answered) return true;
	return input.editableFieldKeys.includes(input.key);
}
