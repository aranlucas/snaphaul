---
name: verify
description: Verify Snaphaul by running the production build against a loopback model gateway, then driving the studio from photo to edited draft and attacking the generate API. Use before shipping a change to app/ or lib/; skip for docs-only or test-only changes.
---

# Verify snaphaul

`pnpm run check:ci` covers the suites, and its browser test fakes `/api/generate`. This drives the real route: photo compression, validation, the model call and the allowance cookie. Only ZeroRouter is a stand-in. No secrets. Run everything from the repository root in one shell.

## Launch

Skip `pnpm dev`: it asks Infisical for real keys.

```sh
OUT=$(mktemp -d)
cat > $OUT/gateway.mjs <<'JS'
// Answers Chat Completions. The price is outside a reversed range, so the app has to repair it.
import { createServer } from "node:http";
createServer(async (request, response) => {
  let body = "";
  for await (const part of request) body += part;
  const images = (body.match(/data:image\/\w+;base64,/g) ?? []).join(" ");
  console.log(`omit-trace=${request.headers["x-zerorouter-omit-trace"]} ${images}`);
  response.setHeader("content-type", "application/json");
  if (body.includes("FAILBRAND")) return response.writeHead(500).end('{"error":{"message":"secret provider detail"}}');
  const listing = { item_identification: "Jacket", title: "Blue jacket", description: "A blue jacket.", item_specifics: [{ name: "Brand", value: "Fixture" }], tags: ["jacket"], category: "Clothing", price_suggested: 99, price_range: [25, 15], price_reasoning: "Stub", photo_notes: ["Blue"] };
  response.end(JSON.stringify({ id: "1", object: "chat.completion", created: 1, model: "stub", choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: JSON.stringify(listing) } }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }));
}).listen(4418, "127.0.0.1");
JS
node $OUT/gateway.mjs > $OUT/gateway.log 2>&1 & GATEWAY=$!
pnpm install --frozen-lockfile && pnpm build
ZEROROUTER_API_KEY=stub ZEROROUTER_BASE_URL=http://127.0.0.1:4418/v1 EBAY_CLIENT_ID= EBAY_CLIENT_SECRET= pnpm exec next start --hostname 127.0.0.1 --port 4408 > $OUT/app.log 2>&1 & APP=$!
curl -s -o /dev/null -w '%{http_code}\n' --retry 40 --retry-delay 1 --retry-connrefused http://127.0.0.1:4408/app
pw() { (cd "$OUT" && npx -y @playwright/cli@latest -s=snaphaul "$@"); }
says() { pw --raw run-code "async page => { await page.getByText(/$1/).first().waitFor({ timeout: 20000 }); return page.getByText(/$1/).first().innerText() }"; }
```

Ready at `200`. Ports 4408 and 4418 must be free. `$OUT/app.log` must say `Ready`.

## Drive

1. Photo to draft. The gateway must log one compressed JPEG with trace storage off. Expect `9 of 10 generations left` and a $15 to $25 range whose suggestion is $25, not $99.

   ```sh
   pw open http://127.0.0.1:4408/app
   pw --raw run-code "async page => { await page.locator('input[type=file]').setInputFiles('$PWD/tests/fixtures/item.png') }"
   says "1 photo added"
   pw click "getByRole('radio', { name: 'Etsy' })"
   pw click "getByRole('button', { name: 'Generate my listing' })"
   says "of 10 generations left"; cat $OUT/gateway.log
   pw --raw run-code "async page => (await page.locator('main').innerText()).match(/\\$\d+/g)"
   pw screenshot --full-page --filename=draft.png
   ```

2. A failed regeneration keeps the seller's edits and costs nothing. Expect the generic failure (never `secret provider detail`), the edited title, and still `9 of 10`. The gateway logs two more calls: the route tries twice.

   ```sh
   pw fill "getByLabel('Title Editable')" "My edited title"
   pw --raw run-code "async page => { const brand = page.getByLabel('Brand', { exact: true }); if (!(await brand.isVisible())) await page.getByText('Fill in what photos can’t tell').click(); await brand.fill('FAILBRAND') }"
   pw click "getByRole('button', { name: 'Generate a new draft' })"; says "Generation failed"
   pw --raw eval "el => el.value" "getByLabel('Title Editable')"; says "of 10 generations left"
   wc -l < $OUT/gateway.log
   ```

3. Attack the API. Expect `400` for no photos, an SVG, a PNG header on text, and six photos; `413` for a 9 MB body; `429` for a used-up cookie. The gateway log must not grow. The one console error is the 502 from step 2.

   ```sh
   post() { curl -s -w ' %{http_code}\n' -H 'content-type: application/json' "$@" http://127.0.0.1:4408/api/generate; }
   png="data:image/png;base64,$(base64 < tests/fixtures/item.png | tr -d '\n')"
   post -d '{"marketplace":"etsy","images":[]}'
   post -d '{"marketplace":"etsy","images":["data:image/svg+xml;base64,PHN2Zy8+"]}'
   post -d '{"marketplace":"etsy","images":["data:image/png;base64,aGVsbG8h"]}'
   post -d "{\"marketplace\":\"etsy\",\"images\":[\"$png\",\"$png\",\"$png\",\"$png\",\"$png\",\"$png\"]}"
   head -c 9000000 /dev/zero | tr '\0' 'x' > $OUT/big; post --data-binary @$OUT/big
   post -b 'sh_session=v; sh_used_v=10' -d "{\"marketplace\":\"etsy\",\"images\":[\"$png\"]}"
   wc -l < $OUT/gateway.log
   pw console error
   ```

Listing quality needs a real `ZEROROUTER_API_KEY`, and live price comparisons need eBay keys: ask the user. BotID runs only on Vercel.

## Clean up

```sh
pw close; kill $APP $GATEWAY
```

Screenshots stay in `$OUT`.

## Report

List the journeys driven, the values printed, and the screenshot paths. Say that the gateway was a stand-in. If the build or start failed, quote the error from the terminal or `$OUT/app.log`.
