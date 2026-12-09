import { redirect } from "next/navigation";

/** Links antigos enviados por e-mail agora vivem na página dedicada. */
export default function AccountCertificatesRedirect() {
	redirect("/certificados");
}
