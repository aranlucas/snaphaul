import { LegalPage } from "../components/legal-page";

export const metadata = { title: "Privacy Policy — Snaphaul" };

export default function Privacy() {
  return (
    <LegalPage title="Privacy Policy" updated="December 16, 2026">
      <p>
        Snaphaul stores an anonymous session cookie to count your free generations. It collects no
        name, email, or account.
      </p>
      <p>
        Photos you upload and the details you type are sent through{" "}
        <a href="https://openrouter.ai/privacy">OpenRouter</a> to the company that runs the AI
        model, such as Google for the free Gemma models. Snaphaul doesn’t store them after the
        request completes, but OpenRouter and that company handle them under their own policies.
        Companies that offer free models may keep what you send, use it to improve their models, and
        have people review it. Don’t upload photos that show faces, documents, addresses, or
        anything else you want kept private.
      </p>
      <p>
        When price comparisons are on, the draft’s title, not your photos, is sent to eBay to find
        similar listings. On the live site, Vercel BotID checks that requests come from a browser.
      </p>
      <p>
        We do not sell your data. Questions? Reach us via the contact information shown when we
        enable accounts.
      </p>
    </LegalPage>
  );
}
