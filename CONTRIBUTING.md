# Contributing

Use fictional data in changes, issues and screenshots. Keep real registries and generated exports outside the checkout. If you encounter private information, avoid posting it in an issue or a pull request.

## Local checks

Use Node.js 20 or later. Run from the repository root. The CLI and core tests use only built-in modules.

```sh
node --test
node kit.mjs verify
```

Or run `npm run check`. In PowerShell you can use `npm.cmd run check`. The included CI job runs on public repositories. Use the same local checks on a private copy.

- Edit logic in [src/registry.mjs](src/registry.mjs), brief formatting in [src/brief.mjs](src/brief.mjs) and CLI behavior in [kit.mjs](kit.mjs).
- The offline renderer embeds the registry, brief, editor, [connection map](src/map.mjs), [draft comparison](src/intake.mjs) and app modules into one module scope. It removes the local registry and editor imports in the comparison module. Avoid external imports, network calls and top-level name collisions.
- The [history prompt](docs/history-prompt.md) appears in the offline builder and CLI. It is generated. Edit the shared sections under [src/prompt](src/prompt) or the openings and delivery steps in [src/prompt.mjs](src/prompt.mjs), then run `node kit.mjs demo`. `guide prompt` is composed from the same sections. Test prompt changes against the three [fictional drafts](example/drafts). Keep personal data, saved reviews and generated private pages outside this repository.
- The [guided build](docs/guide.md) uses [private storage](src/guide-store.mjs), [review decisions](src/guide-decisions.mjs) and [CLI commands](src/guide.mjs). Test it with `node --test tests/conversation.test.mjs`. Those tests create isolated temporary homes. For manual testing, always use a fresh absolute `--home` outside any Git checkout so the exercise cannot touch a real review.
- Keep the short entry points in [AGENTS.md](AGENTS.md), [CLAUDE.md](CLAUDE.md), [GEMINI.md](GEMINI.md) and [Copilot instructions](.github/copilot-instructions.md) consistent. A new user should be able to say “Build my ontology” and complete the review in chat.
- Edit the page template, CSS and source modules under [src](src). Run `node kit.mjs demo` to refresh [open-me.html](open-me.html), [example/brief.md](example/brief.md), [docs/history-prompt.md](docs/history-prompt.md) and [docs/registry.schema.json](docs/registry.schema.json). When a registry field changes, update [src/schema.mjs](src/schema.mjs) with the validator. Include the affected outputs in your change.
- Add a regression test for changed behavior. If a field changes, check validation, the editor, brief, graph, comparison and [reference](docs/reference.md) together.

## Browser checks

Open `open-me.html` directly in a browser with the network disconnected. Try these checks at a desktop and phone width.

1. Resolve `field/17`. Check that `Lantern` needs a choice. The local record must never appear under live evidence.
2. Choose **Build from history → Enter a project manually**. Add evidence with the check date before the event. Correct the date and save.
3. Rename the project. Check that its ID stays stable and the old name resolves. Add a source copy and a shared rule.
4. Save JSON, reload the page, then reopen the download. Compare it against itself in **Review queue**. Expect no changes.
5. Open an invalid JSON file such as `package.json`. The previous map must remain intact. Check dialog focus, Escape, narrow layouts and console errors.

The optional [browser flow](qa/browser.js) automates these core interactions in an isolated Playwright CLI session. From the checkout root, with the CLI already installed, open the fictional demo in a test session and run `playwright-cli run-code --filename qa/browser.js`. The test downloads a fictional registry and reopens it. Use a fresh tab without unsaved edits. For CLIs that block local file URLs, serve a clean checkout on loopback for this test and also try opening the file directly.

Run `playwright-cli run-code --filename qa/history.js` on a fresh demo page to exercise the new-user path. It checks independent drafts, a split, a blocked approval, source selection, a saved review, owner additions and the approved map download. Keep this test on fictional fixtures.

`node qa/run.mjs` runs both flows on a local file, the way continuous integration does. It needs `npm install --no-save --no-package-lock --ignore-scripts playwright@1.65.1` and `npx playwright install chromium` first. To run a single flow, add `browser` or `history`. Check narrow layouts with the system’s fallback font as well.

Checks run on every pull request to a public repository. In a private copy they are skipped unless you set the repository variable `RUN_CHECKS` to `true`.

## Review checklist

- Run the local checks. Inspect the staged paths and the generated output diff.
- Keep the starter usable by opening one file. No telemetry, cloud accounts or extra dependencies in that path.
- Describe the user-visible behavior and remaining limitations. Distinguish fixture results from verified external activity.

Contributions use the repository's [MIT license](LICENSE). Report security vulnerabilities privately as described in [SECURITY.md](SECURITY.md).
