# Agent Ontology Kit

An ontology is a map of things and how they connect. This kit turns your work history into a map of your projects, their old names and the records you trust.

**Want to see one first?** [Try the offline example](#try-it-in-a-browser) with fictional projects. You can do it without an account, a terminal or any of your own files.

## Start in chat

Choose a folder you trust your coding assistant to read. **Paste these two lines together** in its chat.

```text
https://github.com/VJDiPaola/agent-ontology-kit/blob/main/AGENTS.md
Build my ontology
```

The [instructions](AGENTS.md) tell your assistant to check for saved progress, draft the map from work it can access and ask you about gaps or conflicts. It handles the files. You correct the preview and decide when to approve it.

**Before you start**, check your assistant’s privacy settings. It may send context to its provider. The kit saves unencrypted drafts on the machine running the assistant, even before you approve the map. [See where drafts live and what cleanup keeps.](docs/guide.md#private-storage-and-recovery)

**For coding assistants** — read [AGENTS.md](AGENTS.md) before cloning or opening project records. Look here and one folder down for `kit.mjs`. Wait for the result, verify the checkout, then run `guide status` on its own.

[How I built mine](docs/field-guide.md) · [See a finished brief](example/brief.md)

<details>
<summary>If your assistant tries to clone the repo again</summary>

Some assistants start a clone before reading the link. Open your existing checkout or use this more explicit request.

```text
Build my ontology. Check here and one folder down for kit.mjs first. Reuse a verified copy of https://github.com/VJDiPaola/agent-ontology-kit or clone it once if missing. Follow AGENTS.md and guide me in chat.
```

</details>

You can start with a single planning note or a local project you never pushed to GitHub. A note can tell you what was planned. If it mentions a record your assistant can’t check, you can leave that question open. A shared project can go on the map without claiming you wrote it. If your assistant can only see the kit, name one folder or repository it may inspect.

**Link won't open?** Ask the assistant to try Git with its existing access or open a trusted local clone and read [AGENTS.md](AGENTS.md). To save a guided map, the assistant needs Node.js 20 or later and a writable private folder. There are no packages to install. A chat-only assistant can still guide a review and return a readable summary.

### What happens next

1. **Let it look back.** It finds projects you renamed or set aside and tells you which records it could check.
2. **Answer a few questions.** It groups likely matches, shows where sources disagree and asks what it missed. Try “Those two questions mean the same thing. Keep the first one open.” You can also keep an answer in the private review and out of the map.
3. **Approve the preview.** It saves a searchable offline map, a graph and a brief for each project. It gives you a link to open the map. Say **“Continue my ontology”** to resume a review later.

For example, a conversation might go like this.

> **Assistant** · Owl Club and Nightjar Walks have the same project ID. Were they the same project?
>
> **You** · Yes. Keep Owl Club as the old name.
>
> **Assistant** · The newsletter says “open soon.” The organizer updates the booking desk directly. Should I use the desk for availability?
>
> **You** · Yes. Keep the newsletter as a copy. I also ran a supper club.

**Use several assistants?** I built [my own ontology](docs/field-guide.md) by asking each assistant to reconstruct our work independently. For the same workflow, tell each additional assistant **“Build my ontology. Add your history and stop before review.”** Then tell the first one **“Continue my ontology. Compare all the drafts.”** They find the same private workspace when they run under the same local account with access to that folder. No JSON handoff.

**After approval**, ask “What projects are on my map?” or “Give me the brief for Owl Club.” A brief shows where to check a claim, what you decided and what’s still open. You can also [connect a trusted assistant through read-only MCP](docs/agents.md#connect-through-mcp). That connection gives it access to every project.

The kit never logs in to your other tools. Each assistant can only use history it has permission to read. Separate machines and cloud sandboxes need access to an owner-approved shared folder to combine their work. The default folder, `~/.agent-ontology-kit`, holds unencrypted private files outside the repository. See [storage, cleanup and recovery](docs/guide.md#private-storage-and-recovery).

## Try it in a browser

1. On GitHub, open [open-me.html](open-me.html) and choose **Download raw file**. If you already downloaded the ZIP, extract it and use the copy inside. Double-click the file to open it in a browser.
2. Choose **Build from history → Try three sample drafts**. The kit groups four fictional proposals into two projects.
3. Choose **Confirm groups & review**. The newsletter repeats the organizer’s booking information. Pick **Booking desk** as the source to trust, then choose **Review all**.
4. Check the review box and choose **Open practice map**. Select **Get agent brief** to see what a new assistant would learn and which questions are still open.

![The review asks which source owns booking status and identifies the newsletter as a copy of the booking desk.](docs/history-review.png)

Prefer to review files yourself? The [offline walkthrough](docs/build-from-history.md) covers the [standalone history prompt](docs/history-prompt.md), importing drafts, correcting matches and resuming a saved review.

## Try one mix-up

A newsletter says **“open soon.”** A test log says **“passed.”** Can you tell people the bird walks are open for bookings?

**You can say the form passed a local test with fictional guests.** The booking desk owns availability. The test log can't tell you whether the organizer opened reservations.

That's the distinction this kit records. The example is fictional.

![Nightjar Walks linked to a booking desk, a newsletter copy, a test log and a related project in the offline explorer](docs/explorer.png)

The map previews a few connections for the selected project. Hover or tab to a node to highlight its links. Select a source or a test to find its record, or select another project to follow the connection. The dashed line links a copy to its original.

In the built-in example, **Owl Club** resolves to Nightjar Walks. **Lantern** is shared, so the kit asks which project you mean. Choose **Get agent brief** to compare the [output](example/brief.md) with its [source records](example/registry.json).

You can still choose **Enter a project manually** inside **Build from history**. Save edits before closing the tab.

## Use your approved map

In a new conversation with an assistant that can access your private workspace, ask **“Use my approved ontology. Give me the brief for Owl Club.”** Substitute one of your own project names or aliases. It can find the latest approved version even while an update is in progress.

If you want to use a brief elsewhere, read it first and remove anything the recipient shouldn't see. Paste the reviewed brief into a fresh chat with a request like this one.

> Can I announce that Owl Club is taking bookings? Identify the project, cite the strongest relevant evidence, and name the one place I still need to check. Draft only.

For a local agent setup or a fallback interview when history is unavailable, use the [agent playbook](docs/agents.md). The [field guide](docs/field-guide.md) covers the switch from several competing maps to one.

## Try the CLI

Use Node.js 20 or later. There are no packages to install. The commands below read the fictional example.

```sh
git clone https://github.com/VJDiPaola/agent-ontology-kit.git
cd agent-ontology-kit
node kit.mjs combine example/drafts --out ../practice-review
```

Open `../practice-review/review.html` for the fictional comparison. For the chat workflow, your assistant starts with `node kit.mjs guide status` and follows the [guided workflow](docs/guide.md).

You can also query the built-in example directly.

```sh
node kit.mjs trace "Owl Club"
node kit.mjs evidence "Owl Club" --level live
node kit.mjs brief "field/17"
```

The second command finds no primary record for a live booking experience. Change `live` to `local` to see the test. Try `node kit.mjs trace Lantern` to see an ambiguous lookup stop.

For a map from chat, ask your assistant for a project brief. To query a separately saved registry from the terminal, replace the path and project name below with yours.

```sh
node kit.mjs check --file ../my-map/registry.json
node kit.mjs review --file ../my-map/registry.json
node kit.mjs brief "Garden Club" --file ../my-map/registry.json
node kit.mjs build --file ../my-map/registry.json --out ../my-map/export-01
```

**Keep the entire export private.** The generated HTML and graph contain the full map. A brief includes one project's sources, evidence, limits, questions and shared rules. Review it before sending it anywhere.

## Under the hood

The browser and CLI use the [same validator and resolver](src/registry.mjs). Stable IDs survive renames. Each topic points to one original source. A copy can't serve as the original. The evidence query matches an exact level and excludes provisional and superseded records.

| If you want to… | Start here |
| --- | --- |
| Run or resume a guided build | [Harness guide](docs/guide.md) |
| Understand the design and tradeoffs | [Field guide](docs/field-guide.md) |
| See a working agent handoff | [Prompts and acceptance checks](docs/agents.md) |
| Connect another tool or inspect the graph | [Data model and CLI reference](docs/reference.md) · [JSON Schema](docs/registry.schema.json) |
| Change the code or run the tests | [Contributing](CONTRIBUTING.md) |

Built by [Vincent DiPaola](https://github.com/VJDiPaola) · [MIT license](LICENSE) · [Security](SECURITY.md)
