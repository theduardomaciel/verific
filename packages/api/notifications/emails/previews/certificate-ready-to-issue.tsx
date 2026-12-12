import { CertificateReadyToIssueEmail } from "../certificate-ready-to-issue";

import type { CertificateReadyToIssueProps } from "../certificate-ready-to-issue";

const props: CertificateReadyToIssueProps = {
	participantName: "Ana Paula de Souza",
	eventName: "Semana de Computação",
	accessUrl: "https://example.com/certificados",
	options: [
		{ label: "Total do evento", workloadText: "40 horas" },
		{ label: "Participação no evento", workloadText: "2 horas" },
		{ label: "Minicurso de Rust", workloadText: "4 horas" },
	],
	totalWorkloadText: "40 horas",
};

export default function Preview() {
	return <CertificateReadyToIssueEmail {...props} />;
}
