---
name: verify
description: Verify Snaphaul by running the production build with stand-ins for ZeroRouter and eBay, then driving the studio from photo to edited draft and attacking the generate API. Any request that would leave the machine fails the run. Use before shipping a change to app/ or lib/; skip for docs-only or test-only changes.
---

# Verify Snaphaul

`pnpm run check:ci` covers the suites, and its browser test fakes `/api/generate`. This drives the real route: photo compression, validation, the model call, price comparisons and the allowance cookie. ZeroRouter and eBay are replaced inside the server process by [outside.mts](../../../test/verify/outside.mts). No secrets are needed. Do not use `pnpm dev` for this: it asks Infisical for real keys.

Run everything from the repository root in one zsh or bash shell. Needs `pnpm`, `jq`, `lsof` and Google Chrome.

## Launch

The run builds a copy of your working tree, without ignored files and `.env*`, in a folder of its own, with an empty home folder and none of your shell's variables. The checkout stays untouched and two runs can go side by side. Only this step uses the network, for packages and the page's Google fonts.

```sh
REPO=$PWD NAME=verify.snaphaul URL= CHECKED= PROXY_PORT= SUMS= EVIDENCE=${VERIFY_EVIDENCE:-$(mktemp -d)} || EVIDENCE=
RUN=$(mktemp -d) && [ -n "$RUN" ] && RUN=$(cd "$RUN" && pwd -P) || RUN=
[ -n "$EVIDENCE" ] && mkdir -p "$EVIDENCE" && EVIDENCE=$(cd "$EVIDENCE" && pwd -P) || EVIDENCE=
COPY=$RUN/app LOG=$EVIDENCE/server.jsonl
HOLD="--import=data:text/javascript,process.getBuiltinModule('fs').openSync(process.env.VERIFY_MARKER%2C'r+')"
clean_env() { [ -n "$RUN" ] && env -i PATH="$PATH" HOME="$RUN/home" TMPDIR="${TMPDIR:-/tmp}" LANG=en_US.UTF-8 HUSKY=0 VERIFY_MARKER="$RUN/.verify-run" NODE_OPTIONS="$HOLD" NEXT_TELEMETRY_DISABLED=1 PORTLESS_STATE_DIR="$RUN/portless" PORTLESS_HTTPS=0 PORTLESS_SYNC_HOSTS=0 PORTLESS_PORT="$PROXY_PORT" "$@" < /dev/null; }
list_sources() { (cd "${REPO:?}" && comm -23 <(git -c core.quotePath=false ls-files -co --exclude-standard | sort -u) <(git -c core.quotePath=false ls-files -d | sort -u) | grep -vE '(^|/)\.env[^/]*$'); }
sum_sources() { list_sources | (cd "${1:?}" && tr '\n' '\0' | xargs -0 shasum 2> /dev/null); }
unused_port() { node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})'; }
run_portless() { clean_env "$COPY/node_modules/.bin/portless" "$@"; }
serve_copy() { cd "$COPY" && run_portless run --no-worktree --name "$NAME" env ZEROROUTER_API_KEY=stand-in ZEROROUTER_BASE_URL=http://gateway.invalid/v1 EBAY_CLIENT_ID=stand-in EBAY_CLIENT_SECRET=stand-in VERIFY_LOG="$LOG" NODE_OPTIONS="$HOLD --import=$COPY/test/verify/outside.mts" node node_modules/next/dist/bin/next start --hostname 127.0.0.1; }
run_key() { printf '%s\n' "$RUN" "$REPO" "$EVIDENCE" && LC_ALL=C ls -di "$RUN" "$EVIDENCE"; }
launch() {
  [ -n "$RUN" ] && [ "$COPY" = "$RUN/app" ] && [ -n "$EVIDENCE" ] && grep -qs '"name": "snaphaul"' "$REPO/package.json" || { echo "STOP: not in the repository root, or no temporary folder"; return 1; }
  case "$EVIDENCE/" in "$RUN/"*) return 1;; esac
  mkdir "$RUN/home" "$COPY" && run_key > "$RUN/.verify-run" && : > "$LOG" || return 1
  SUMS=$(sum_sources "$REPO"); list_sources | tar -C "$REPO" -cf "$RUN/copy.tar" -T - && tar -xf "$RUN/copy.tar" -C "$COPY" || return 1
  (cd "$COPY" && clean_env pnpm install --frozen-lockfile && clean_env pnpm build && clean_env npm install --silent --prefix "$RUN/cli" @playwright/cli@0.1.27) > "$EVIDENCE/build.log" 2>&1 || return 1
  PROXY_PORT=$(unused_port) && [ -n "$PROXY_PORT" ] || return 1
  URL=http://$NAME.localhost:$PROXY_PORT; serve_copy > "$EVIDENCE/app.log" 2>&1 & local app=$!
  for i in $(seq 60); do sleep 0.5; curl -sf -m 10 -o /dev/null "$URL/" && return 0; kill -0 "$app" || return 1; done; return 1
}
printf 'RUN=%q REPO=%q EVIDENCE=%q\n' "$RUN" "$REPO" "$EVIDENCE"; launch && echo "launch 0" || { echo "launch failed"; false; }
```

`launch 0` means that something answers; Doctor proves that it is this app. Otherwise read `build.log` and `app.log` in `$EVIDENCE`, clean up and stop. After an edit: Clean up, then Launch, Helpers and Doctor again.

## Helpers

```sh
raw_browser() { (cd "${EVIDENCE:?}" && clean_env "$RUN/cli/node_modules/.bin/playwright-cli" -s="${RUN##*/}" "$@"); }
pw() { [ -n "$CHECKED" ] || { echo "STOP: Doctor has not passed" >&2; return 1; }; raw_browser "$@"; }
act() { local out; out=$(pw --raw "$@" 2>&1) || { echo "FAILED: $*"; echo "$out" | head -8; return 1; }; }
read_page() { pw --raw eval "$1" | jq -r .; }
equal() { [ -n "$CHECKED" ] || { echo "STOP: Doctor has not passed"; return 1; }; [ "$2" = "$3" ] && echo "ok $1: $2" || { echo "FAILED: $1 is '$2', not '$3'"; return 1; }; }
press_button() { act click "getByRole('button', { name: '$1', exact: true })"; }
has_text() { act run-code "async page => { await page.getByText($(jq -n --arg t "$1" '$t')).filter({ visible: true }).first().waitFor({ timeout: ${2:-20000} }); }" && echo "ok shows: $1"; }
fresh_studio() { act goto "$URL/app" && act cookie-clear && act reload; }
add_photos() { act run-code "async page => { await page.locator('input[type=file]').setInputFiles($(printf '%s\n' "$@" | jq -R . | jq -sc .)); await page.getByRole('group', { name: 'Your photos' }).and(page.locator(':enabled')).waitFor(); }"; }
choose_market() { act click "getByRole('radio', { name: '$1' })"; }
set_brand() { act run-code "async page => { const brand = page.getByLabel('Brand', { exact: true }); if (await brand.isHidden()) await page.getByText('Fill in what photos can’t tell').click(); await brand.fill('$1'); }"; }
draft_line() { read_page '() => { const text = (s) => document.querySelector(s)?.textContent ?? "-"; return [text(".editor-heading h2"), document.querySelector("#listing-title")?.value, text(".price-line"), text(".comps-note").split(".")[0], text(".allowance")].join(" | "); }'; }
draft_is() { equal "$1" "$(draft_line)" "$2"; }
count_events() { jq -rs --arg e "$1" '[.[] | select(.event == $e)] | length' "$LOG"; }
last_model() { jq -rs '[.[] | select(.event == "model")][-1] | "\(.marketplace) \(.brand) \(.photos | join(","))"' "$LOG"; }
post_api() { [ -n "$CHECKED" ] || { echo "STOP: Doctor has not passed"; return 1; }; curl -s -w ' %{http_code}' -H 'content-type: application/json' "$@" "$URL/api/generate"; }
stayed_quiet() {
  local seen; seen=$(pw --raw requests --static | grep -oE '(https?|wss?)://[^ ]+')
  [ -n "$seen" ] && equal "requests to other hosts" "$(echo "$seen" | grep -vF "$URL/")" "" && equal "server requests to other hosts" "$(jq -r 'select(.event == "outside") | .to' "$LOG" 2>&1)" "" && equal "console problems" "$(pw --raw console warning | grep -E '^\[(ERROR|WARNING)\]')" ""
}
```

`draft_line` prints the marketplace, the title, the price, the eBay comparison and the allowance. `last_model` prints what the gateway got: marketplace, brand and photo types. `add_photos` takes full paths. Any `FAILED:` line is a finding. `stayed_quiet` covers the page since it was last loaded, and the server since Launch.

## Doctor

```sh
checks() (
  set -o pipefail
  local listeners route server build
  run_portless doctor > "$EVIDENCE/portless.txt" && listeners=$(lsof -nP -t -iTCP:"$PROXY_PORT" -sTCP:LISTEN | sort -u) && [ -n "$listeners" ] && [ "$listeners" = "$(cat "$RUN/portless/proxy.pid")" ] && echo "proxy is ours" &&
    route=$(run_portless list --json | jq -er --arg h "$NAME.localhost" '.routes[] | select(.hostname == $h) | "\(.pid) \(.port)"') && ps -ww -o command= -p "${route% *}" | grep -qF "$RUN/" && echo "route is ours" &&
    server=$(lsof -nP -t -iTCP:"${route#* }" -sTCP:LISTEN) && listeners=$(lsof -nP -a -p "$server" -d cwd -Fn | grep '^n') && [ "$listeners" = "n$COPY" ] && echo "server runs in the copy" &&
    listeners=$(lsof -nP -iTCP:"${route#* },$PROXY_PORT" -sTCP:LISTEN -Fn) &&
    printf '%s\n' "$listeners" | awk -v a="${route#* }" -v b="$PROXY_PORT" '/^n/ { if ($0 !~ /^n(127\.0\.0\.1|\[::1\]):/) bad=1; seen[$NF]=1 } END { exit (bad || !(a in seen && b in seen)) }' FS=: && echo "servers listen on this machine only" &&
    [ "$(jq -r --arg p "$server" 'select(.event == "armed" and (.pid | tostring) == $p) | .event' "$LOG")" = armed ] && echo "server cannot leave the machine" &&
    build=_next/static/$(cat "$COPY/.next/BUILD_ID")/_buildManifest.js && curl -sf -m 10 "$URL/$build" | cmp - "$COPY/.next/${build#_next/}" && echo "server has this build" &&
    [ -n "$SUMS" ] && [ "$SUMS" = "$(sum_sources "$REPO")" ] && [ "$SUMS" = "$(sum_sources "$COPY")" ] && echo "build is current" &&
    printf '{"browser":{"isolated":true,"launchOptions":{"args":["--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE *.localhost"]}}}' > "$RUN/browser.json" &&
    raw_browser open --config="$RUN/browser.json" "$URL/app" > /dev/null && [ "$(raw_browser --raw eval '() => location.origin + " " + document.title')" = "\"$URL Snaphaul — Photos in, listing drafts out\"" ] && echo "browser shows it" &&
    [ "$(raw_browser --raw eval '() => fetch("http://192.0.2.1/", { signal: AbortSignal.timeout(5000) }).catch((error) => error.name + ": " + error.message)')" = '"TypeError: Failed to fetch"' ] && echo "browser cannot leave the machine"
)
doctor() {
  CHECKED=
  [ -n "$EVIDENCE" ] && [ -n "$RUN" ] && [ "$COPY" = "$RUN/app" ] && [ -n "$PROXY_PORT" ] && [ "$URL" = "http://$NAME.localhost:$PROXY_PORT" ] || return 1
  (set -o pipefail; run_key | cmp - "$RUN/.verify-run") || return 1
  checks > "$EVIDENCE/doctor.txt" 2>&1 && CHECKED=1
  cat "$EVIDENCE/doctor.txt"; [ -n "$CHECKED" ] || { echo "STOP: Doctor failed after the last line above"; return 1; }
}
doctor
```

Expect nine lines. The checks stop at the first that fails, and every later step refuses to run until all have passed.

## Drive

[features/README.md](features/README.md) lists each feature. Run the files your change touches, or all three for a change to shared code, dependencies or the build.

## Evidence

Everything goes in `$EVIDENCE`, outside the repository: screenshots, logs, and `server.jsonl` with every model call, eBay search and refused connection. Open every screenshot.

## Clean up

In a new shell, paste the `RUN=… REPO=… EVIDENCE=…` line that Launch printed first.

```sh
run_key() { printf '%s\n' "$RUN" "$REPO" "$EVIDENCE" && LC_ALL=C ls -di "$RUN" "$EVIDENCE"; }
valid_run() (
  set -o pipefail
  [ -n "$RUN" ] && [ -n "$REPO" ] && [ -n "$EVIDENCE" ] && [ -d "$EVIDENCE" ] &&
    [ "$(cd "$RUN" && pwd -P)" = "$RUN" ] && [ -f "$RUN/.verify-run" ] && [ ! -L "$RUN/.verify-run" ] &&
    run_key | cmp - "$RUN/.verify-run"
)
list_ours() {
  local processes folders files uid
  uid=$(id -u) && processes=$(ps -axww -o pid=,ucomm=,command=) &&
    folders=$(lsof -a -u "$uid" -d cwd -Fpn) && files=$(lsof -Fpna "$RUN/.verify-run") || return 1
  printf '%s\n' "$processes" '== folders' "$folders" '== files' "$files" | RUN="$RUN" ME=$$ awk '
    /^== / { if (pending) exit 1; mode=$2; next }
    !mode { pid=$1; live[pid]=$2; rows++; if (index($0, ENVIRON["RUN"] "/")) busy[pid]=1; next }
    /^p/ { if (pending || $0 !~ /^p[0-9]+$/) exit 1; pid=substr($0,2); accessMode=""; pending=1; next }
    /^a/ { accessMode=$0; pending=1; next }
    /^n/ { pending=0; name=substr($0,2)
      if (mode=="folders") { cwd[pid]=1; dirs++; if (index(name "/", ENVIRON["RUN"] "/")==1) busy[pid]=1 }
      else if (name!=ENVIRON["RUN"] "/.verify-run") exit 1
      else if (accessMode=="au") owned[pid]=1
      else if (accessMode=="ar") witness[pid]=1; else exit 1 }
    END { me=ENVIRON["ME"]; if (pending || rows<2 || dirs<2 || !live[me] || !cwd[me] || !witness[me]) exit 1
      for (p in owned) { if (live[p]!="node" || !cwd[p] || p==me) exit 1; if (!first) first=p }
      if (first) print first; else for (p in busy) { print "busy"; break } }'
}
clean_up() {
  local left=unknown holder i
  valid_run || { echo "STOP: invalid run"; return 1; }
  for i in {1..20}; do
    left=$(list_ours) || { echo "STOP: incomplete process inspection"; return 1; }
    [ -n "$left" ] || break
    case "$left" in
      busy*) sleep 0.5;;
      ''|*[!0-9]*) return 1;;
      *) [ "$left" -gt 1 ] && holder=$(lsof -a -p "$left" -t "$RUN/.verify-run") &&
           [ "$holder" = "$left" ] && kill "$left" || return 1;;
    esac
  done 9<"$RUN/.verify-run" || return 1
  [ -z "$left" ] && valid_run && rm -rf "${RUN:?}" || { echo "STOP: retained $RUN"; return 1; }
  CHECKED=; echo "all processes stopped, run folder removed"
  ls "$EVIDENCE" && echo "evidence: $EVIDENCE" && git -C "$REPO" --no-pager status --short
}
clean_up
```

Launch keeps the marker open in Node processes, including the detached proxy. Cleanup checks the shell's read-only marker and signals only processes still holding the marker. Other users of the folder block removal. After an interruption or inspection failure, keep the run and evidence and retry cleanup.

## Report

Give each step you ran, the line that proves it, the screenshot paths and the evidence path. Say that ZeroRouter and eBay were stand-ins. Not covered: listing quality, real prices, BotID (it runs only on Vercel) and the deployed site.
