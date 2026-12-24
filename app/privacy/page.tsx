import { LegalPage } from "../components/legal-page";

export const metadata = { title: "Privacy Policy — Snaphaul" };

export default function Privacy() {
  return (
    <LegalPage title="Privacy Policy" updated="December 23, 2026">
      <p>
        Snaphaul stores an anonymous session cookie to count your free generations. It collects no
        name, email, or account.
      </p>
      <p>
        Photos you upload and the details you type are sent through ZeroRouter, an AI gateway run by
        Snaphaul’s owner, to an AI provider it picks for each draft, such as OpenAI or Google. Some
        providers pass them on to another company that runs the model. Snaphaul doesn’t store them
        after the request completes, and it tells ZeroRouter not to save them or your draft.
        ZeroRouter keeps a record of each request, such as its time, model, and size. AI providers
        handle what they receive under their own policies. Companies that offer free models may keep
        what you send, use it to improve their models, and have people review it. Don’t upload
        photos that show faces, documents, addresses, or anything else you want kept private.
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
