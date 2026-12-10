import { CertificateRequestReceivedEmail } from "../certificate-request-received";

import type { CertificateRequestReceivedProps } from "../certificate-request-received";

const props: CertificateRequestReceivedProps = {
	recipientName: "Maria Silva",
	eventName: "Semana de Computação",
	participantName: "Ana Paula de Souza",
	reason: "Atividade não contabilizada",
	activityTitle: "Minicurso de Rust",
	message: "Participei dos dois dias, mas só o primeiro apareceu.",
	accessUrl: "https://example.com/dashboard/certificates",
};

export default function Preview() {
	return <CertificateRequestReceivedEmail {...props} />;
}
