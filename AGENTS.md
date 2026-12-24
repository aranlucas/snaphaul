<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Verify

Run `pnpm run check:ci` (about 27 seconds with Chromium cached). On fresh Linux hosts,
first run `pnpm test:e2e:install --with-deps`. Fixtures replace live ZeroRouter and eBay
calls. It does not exercise deployed BotID.

## Conventions

- **Scripts:** before adding a script file or a script entry that runs one, try a flag of an existing tool, its config, a maintained plugin, a one-line native command, then a test in the existing runner. A custom script is only for repo-specific behavior: its first comment says which native option failed and why, it has a test, and the PR quotes that comment.
- **Libraries:** before hand-writing general-purpose code, use a maintained, typed library, preferring existing dependencies. A PR that adds a dependency says why; a PR that hand-writes covered functionality names the library and why it didn't fit.
- **Tests:** first state the behavior protected, a credible mistake it should catch, and an independently justified expected result. Test contracts, not internals; don't repeat implementation logic in assertions or mocks. Never delete or weaken a failing test to make the suite pass.
