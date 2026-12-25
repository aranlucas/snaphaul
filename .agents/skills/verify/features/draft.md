# Draft

The seller adds photos, picks a marketplace and gets a draft: title, description, specifics, tags and a price. Everything but the specifics can be edited or copied, and a new draft keeps the earlier one.

## Sub-features

- Photo to draft, with the price repaired
- eBay asking prices, and a draft without them when eBay fails
- Marketplace limits for titles and tags
- Editing, copying and restoring
- New item

## How to get to it (user POV)

Open `/app`, choose a photo and a marketplace, and press **Generate my listing**.

## Driving it with playwright-cli

Preconditions: Launch, Helpers and Doctor have passed in this shell.

1. Make an Etsy draft. The gateway gets one JPEG, although the photo is a PNG. The suggestion is $25, not $99.

   ```sh
   fresh_studio; act resize 1280 1000; add_photos "$COPY/tests/fixtures/item.png"; has_text '1 photo added.'
   set_brand Fixture; choose_market Etsy; press_button 'Generate my listing'; has_text 'Etsy draft'
   draft_is "Etsy" 'Etsy draft | Blue jacket for Etsy | $25Range $15–$25 | 7 live eBay listings ask a median of $40 ($30–$60) | 9 of 10 generations left'
   equal "gateway got" "$(last_model)" "Etsy Fixture image/jpeg"
   ```

2. Remove the tag that is too long for Etsy.

   ```sh
   tag_line() { read_page '() => [...document.querySelectorAll(".tag-list li > span")].map((e) => e.textContent).join(", ")'; }
   equal "tags" "$(tag_line)" "jacket, a tag that is far too long for Etsy · Over 20 characters"
   press_button 'Remove tag a tag that is far too long for Etsy'; equal "tags after" "$(tag_line)" "jacket"
   ```

3. Type a title that is too long for Etsy, then a short one, and copy it. The clipboard is a stand-in in the page, so your own clipboard stays as it is.

   ```sh
   act eval '() => { Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text) => { window.copied = text; } } }); }'
   act fill "getByLabel('Title Editable')" "$(printf 'x%.0s' $(seq 141))"; has_text '141 / 140 characters · Over the marketplace limit'
   act fill "getByLabel('Title Editable')" "My edited title"; press_button 'Copy title'; has_text 'Title copied.'
   equal "copied" "$(read_page '() => window.copied')" "My edited title"
   press_button 'Copy full listing'; has_text 'Full listing copied.'
   equal "copied" "$(read_page '() => window.copied.split("\n").filter(Boolean).join(" / ")')" 'My edited title / A blue jacket. / Item specifics: / Brand: Fixture / Category: Clothing / Tags: jacket / Suggested price: $25 (range $15–25)'
   act run-code 'async page => { await page.evaluate(() => scrollTo(0, 0)); }'; act screenshot --full-page --filename=draft.png
   ```

4. Make a Poshmark draft from the same photo, while eBay is down. The draft has no comparison. The Etsy draft comes back with the edited title.

   ```sh
   press_button 'Poshmark'; has_text 'Poshmark draft'
   draft_is "Poshmark" 'Poshmark draft | Blue jacket for Poshmark | $25Range $15–$25 | - | 8 of 10 generations left'
   press_button 'Restore previous draft'; draft_is "restored" 'Etsy draft | My edited title | $25Range $15–$25 | 7 live eBay listings ask a median of $40 ($30–$60) | 8 of 10 generations left'
   equal "tags" "$(tag_line)" "jacket"
   ```

5. Start a new item. Photos, details and drafts are gone, and the allowance stays.

   ```sh
   press_button 'New item'; has_text '0 photos added.'
   draft_is "new item" '- |  | - | - | 8 of 10 generations left'
   equal "brand is empty" "$(read_page '() => document.querySelector(".detail-grid input").value === ""')" true
   stayed_quiet
   ```

## Gotchas

- Step 3 replaces the clipboard only until the page is loaded again.
