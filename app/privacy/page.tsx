import { LegalPage } from "../components/legal-page";

export const metadata = { title: "Privacy Policy — Snaphaul" };

export default function Privacy() {
  return (
    <LegalPage title="Privacy Policy" updated="August 21, 2026">
      <p>
        Snaphaul stores an anonymous session cookie to count your free generations — no name, email,
        or account is collected. Photos you upload and the details you type are sent to our AI
        provider (OpenRouter) solely to generate your listing and are not stored by us after the
        request completes. We do not sell your data. Questions? Reach us via the contact information
        shown when we enable accounts.
      </p>
    </LegalPage>
  );
}
