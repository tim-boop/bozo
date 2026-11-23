# MCP.md — the two servers, and what they are for

Both are configured in `.mcp.json` at the root of `companion/`.

```json
{
  "mcpServers": {
    "shadcn": { "command": "npx", "args": ["shadcn@latest", "mcp"] },
    "expo":   { "type": "http", "url": "https://mcp.expo.dev/mcp" }
  }
}
```

---

## shadcn — so components get installed, not invented

This is the one that enforces [COMPONENTS.md](COMPONENTS.md). It gives an agent
tools to **browse, search, and install** from any configured registry, so a
component arrives as real source pulled from `reactnativereusables.com` rather
than as something plausible-looking that was typed out.

**Use it in plain language.** "Add a textarea and a hover card", or "what
components are available for a date range picker" — it resolves to the right
`@rnr/...` registry calls. The equivalent by hand:

```bash
npx shadcn@latest add @rnr/textarea @rnr/hover-card
```

**Requirements it is fussy about**, because the error messages are unhelpful:

- `components.json` needs every alias including **`utils`**. Missing it produces
  "Invalid configuration found" with no indication of which key.
- The `registries` map is what makes `@rnr` resolve:
  `"@rnr": "https://reactnativereusables.com/r/nativewind/{name}.json"`.
- It reports "Installing dependencies" but does **not** install
  `class-variance-authority`, `clsx`, or `tailwind-merge`.

## Expo — docs, builds, and driving the phone

Remote, OAuth, streamable HTTP (`https://mcp.expo.dev/mcp`). Sign in with your
Expo account in the browser when prompted.

Three things it is genuinely good for:

1. **Live SDK docs.** Expo's API surface changes every release and its answers
   from memory are frequently a version behind. Ask it rather than guessing which
   config plugin options exist.
2. **EAS.** Build status, workflow logs, failures, TestFlight feedback.
3. **Driving a running app.** With a dev server and a connected device it can take
   screenshots, tap through flows, and collect logs. That closes the loop for UI
   work: a change can be *looked at* rather than reasoned about.

## Which to reach for

| Question | Server |
|---|---|
| "Is there a component for X?" | shadcn |
| "Add X to the project" | shadcn |
| "What options does this config plugin take?" | expo |
| "Why did the Android build fail?" | expo |
| "Show me what the Appearance screen looks like now" | expo |
| "Does the protocol still match the firmware?" | neither — `npm test` |

## When neither is the answer

The protocol and sync logic in `src/` is deliberately dependency-free and runs
under bare `node --test`. Do not reach for an MCP server to reason about it — run
the tests. `./tools/sig_parity.sh` compiles the real firmware header and proves the
hash still matches, which no amount of documentation lookup can tell you.
