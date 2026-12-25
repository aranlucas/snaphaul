# Failures and limits

A failed or cancelled request must not cost a generation or lose the seller's edits, and the API refuses bad input before it calls the model.

## Sub-features

- One retry, then a plain error message
- Cancel
- Ten free generations for each browser
- Refused API input

## How to get to it (user POV)

Failures show under the **Generate** button, with **Try again**. The allowance is at the top right.

## Driving it with playwright-cli

Preconditions: Launch, Helpers and Doctor have passed in this shell.

1. Let the first of two tries fail. The seller gets a draft and pays once.

   ```sh
   fresh_studio; act resize 1280 1000; add_photos "$COPY/tests/fixtures/item.png"; [ $(($(count_events model) % 2)) = 0 ] || { set_brand Fixture; press_button 'Generate my listing'; has_text 'eBay draft'; fresh_studio; add_photos "$COPY/tests/fixtures/item.png"; }
   before=$(count_events model); set_brand ONCE; press_button 'Generate my listing'; has_text 'eBay draft'
   draft_is "after a retry" 'eBay draft | Blue jacket for eBay | $25Range $15–$25 | 7 live eBay listings ask a median of $40 ($30–$60) | 9 of 10 generations left'
   equal "model calls" "$(($(count_events model) - before))" 2
   ```

2. Let both tries fail. The edited title stays, the provider's own words never show, and the allowance is the same. The next draft proves that: it costs the second generation, not the third.

   ```sh
   act fill "getByLabel('Title Editable')" "My edited title"; before=$(count_events model)
   set_brand FAIL; press_button 'Generate a new draft'; has_text 'Generation failed, please try again.'
   draft_is "after a failure" 'eBay draft | My edited title | $25Range $15–$25 | 7 live eBay listings ask a median of $40 ($30–$60) | 9 of 10 generations left'
   equal "model calls" "$(($(count_events model) - before))" 2
   equal "provider words" "$(read_page '() => document.body.textContent.includes("secret")')" false
   act run-code 'async page => { await page.evaluate(() => scrollTo(0, 0)); }'; act screenshot --full-page --filename=failed.png
   equal "console errors" "$(pw --raw console error | grep -c '^\[ERROR\].*502')" 1
   set_brand Fixture; press_button 'Generate a new draft'; has_text '8 of 10 generations left'
   ```

3. Cancel a slow answer. The message comes at once, and the late answer changes nothing.

   ```sh
   fresh_studio; add_photos "$COPY/tests/fixtures/item.png"; set_brand SLOW
   act run-code 'async page => { await page.getByRole("button", { name: "Generate my listing" }).click(); await page.getByText("Making room for the words.").waitFor(); await page.getByRole("button", { name: "Cancel" }).click(); await page.getByText("Stopped waiting.").waitFor({ timeout: 2000 }); }'; sleep 6
   draft_is "after the late answer" '- |  | - | - | 10 free generations / session'
   stayed_quiet
   ```

4. Make a draft: the cancelled one was free. Then use the last generation and try once more. The cookie has to be the server's own.

   ```sh
   set_brand Fixture; press_button 'Generate my listing'; has_text '9 of 10 generations left'
   act run-code 'async page => { const context = page.context(); const used = (await context.cookies()).find((c) => c.name.startsWith("sh_used_")); await context.addCookies([{ ...used, value: "9" }]); }'
   press_button 'Generate a new draft'; has_text '0 of 10 generations left'
   equal "locked" "$(read_page '() => document.querySelector(".generate-button").disabled')" true
   act reload; add_photos "$COPY/tests/fixtures/item.png"; press_button 'Generate my listing'; has_text 'all 10 free generations'
   ```

5. Attack the API. Each request is refused and the model is never called.

   ```sh
   before=$(count_events model); png="data:image/png;base64,$(base64 < "$COPY/tests/fixtures/item.png" | tr -d '\n')"
   bad='{"error":"Invalid request"} 400'
   equal "no photos" "$(post_api -d '{"marketplace":"etsy","images":[]}')" "$bad"
   equal "SVG" "$(post_api -d '{"marketplace":"etsy","images":["data:image/svg+xml;base64,PHN2Zy8+"]}')" "$bad"
   equal "text as PNG" "$(post_api -d '{"marketplace":"etsy","images":["data:image/png;base64,aGVsbG8h"]}')" "$bad"
   equal "web address" "$(post_api -d '{"marketplace":"etsy","images":["http://127.0.0.1/a.png"]}')" "$bad"
   equal "six photos" "$(post_api -d "$(jq -nc --arg p "$png" '{marketplace:"etsy",images:[$p,$p,$p,$p,$p,$p]}')")" "$bad"
   equal "other marketplace" "$(post_api -d "$(jq -nc --arg p "$png" '{marketplace:"amazon",images:[$p]}')")" "$bad"
   head -c 9000000 /dev/zero | tr '\0' 'x' > "$RUN/big"
   equal "9 MB" "$(post_api --data-binary @"$RUN/big")" '{"error":"Request is too large"} 413'
   equal "used up" "$(post_api -b 'sh_session=v; sh_used_v=10' -d "$(jq -nc --arg p "$png" '{marketplace:"etsy",images:[$p]}')")" '{"error":"You'"'"'ve used all 10 free generations. Unlimited access is coming soon!"} 429'
   equal "model calls" "$(($(count_events model) - before))" 0
   equal "good request" "$(post_api -d "$(jq -nc --arg p "$png" '{marketplace:"etsy",images:[$p]}')" | jq -r '"\(.listing.title) \(.remaining)"' 2> /dev/null | head -1)" "Blue jacket for Etsy 9"
   equal "9 MB in pieces" "$(post_api -H 'transfer-encoding: chunked' --data-binary @"$RUN/big")" '{"error":"Request is too large"} 413'; post_api -d '{}' > /dev/null
   ```

## Gotchas

- The failures in steps 2 and 4 are console errors, so `stayed_quiet` runs only after step 3.
- Step 3 clicks **Generate** and **Cancel** in one command, because the browser tool waits for a running request after a click. The fixed wait proves that something does not happen.
- The app closes the connection after the 9 MB in pieces, and the local proxy then answers the next request with a 502 of its own. The last command in step 5 uses that one up.
- `ONCE` counts calls since Launch. Step 1 first makes the count even.
