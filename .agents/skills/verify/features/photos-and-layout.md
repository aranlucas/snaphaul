# Photos and layout

Up to five photos, shrunk in the browser before they are sent. The landing page, the studio and the legal pages work on a phone.

## Sub-features

- Several photos, a file of another type, a sixth photo, removing one
- Phone layout
- Landing page, terms and privacy

## How to get to it (user POV)

Press **Choose photos** in the studio, or drop or paste images there. The other pages are linked at the top and bottom.

## Driving it with playwright-cli

Preconditions: Launch, Helpers and Doctor have passed in this shell.

1. Add a photo and a text file together. The photo is kept and the text file is refused by name.

   ```sh
   fresh_studio; act resize 1280 1000; for i in 1 2 3 4 5 6; do cp "$COPY/tests/fixtures/item.png" "$RUN/photo-$i.png"; done; echo hello > "$RUN/notes.txt"
   photo_line() { read_page '() => [document.querySelector(".count").textContent, [...document.querySelectorAll(".photo-frame img")].map((i) => i.alt + (i.naturalWidth ? "" : " (broken)")).join(", "), document.querySelector(".source-panel [role=alert]")?.textContent ?? "-"].join(" | ")'; }
   add_photos "$RUN/photo-1.png" "$RUN/notes.txt"; equal "mixed" "$(photo_line)" "1 / 5 | View 1: photo-1.png | notes.txt: use JPEG, PNG, WebP or GIF."
   ```

2. Add five more. Four fit.

   ```sh
   add_photos "$RUN/photo-2.png" "$RUN/photo-3.png" "$RUN/photo-4.png" "$RUN/photo-5.png" "$RUN/photo-6.png"
   equal "too many" "$(photo_line)" "5 / 5 | View 1: photo-1.png, View 2: photo-2.png, View 3: photo-3.png, View 4: photo-4.png, View 5: photo-5.png | You can add up to 5 photos. Remove one to make room."
   ```

3. Remove the first, add a big photo and generate. The gateway gets five JPEGs, and the big one was made smaller. It is random noise, so that it stays too large unless the app also limits the file size.

   ```sh
   press_button 'Remove photo 1'; equal "removed" "$(photo_line | cut -d'|' -f1,2)" "4 / 5 | View 1: photo-2.png, View 2: photo-3.png, View 3: photo-4.png, View 4: photo-5.png "
   act run-code 'async page => { const data = await page.evaluate(() => { const c = document.createElement("canvas"); c.width = 3000; c.height = 2000; const x = c.getContext("2d"); for (let y = 0; y < 2000; y += 7) for (let z = 0; z < 3000; z += 7) { x.fillStyle = `hsl(${Math.random() * 360} 70% 50%)`; x.fillRect(z, y, 7, 7); } return c.toDataURL("image/png").split(",")[1]; }); await page.locator("input[type=file]").setInputFiles({ name: "big.png", mimeType: "image/png", buffer: Buffer.from(data, "base64") }); await page.getByText("5 photos added.").waitFor({ timeout: 20000 }); }'
   equal "size" "$(read_page '() => { const i = [...document.querySelectorAll(".photo-frame img")].at(-1); return `${i.naturalWidth <= 1024} ${i.src.slice(0, 15)} ${i.src.length < 600000}`; }')" "true data:image/jpeg true"
   press_button 'Generate my listing'; has_text 'eBay draft'; equal "gateway got" "$(last_model)" "eBay  image/jpeg,image/jpeg,image/jpeg,image/jpeg,image/jpeg"
   ```

4. Look at the draft on a phone, then at the other pages. Nothing scrolls sideways.

   ```sh
   too_wide() { read_page '() => [...document.querySelectorAll("a:not(.skip-link), button, textarea, h1, h2, p, img")].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.left < 0 || r.right > innerWidth); }).length + " " + (document.documentElement.scrollWidth > innerWidth)'; }
   act resize 390 844; equal "studio" "$(too_wide)" "0 false"; act run-code 'async page => { await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" })); }'; act screenshot --full-page --filename=phone-studio.png; stayed_quiet
   for place in / /terms /privacy; do act goto "$URL$place"; equal "$place" "$(read_page '() => document.querySelector("h1").textContent.length > 5') $(too_wide)" "true 0 false"; stayed_quiet; done
   act goto "$URL/"; act screenshot --full-page --filename=phone-home.png; act resize 1280 1000; act screenshot --full-page --filename=home.png
   ```

5. Go from the landing page to the studio.

   ```sh
   act click "locator('a[href=\"/app\"]').first()"; has_text 'Your listing studio.'; equal "path" "$(read_page '() => location.pathname')" /app
   ```

## Gotchas

- A full-page screenshot of a scrolled page shows the hidden **Skip to studio** link in the middle. Scroll to the top first.
