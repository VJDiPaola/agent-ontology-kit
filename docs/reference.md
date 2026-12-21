# Registry and CLI reference

For a guided build, [start in chat](../README.md#start-in-chat). For a manual file review, use [Build from history](build-from-history.md). The [fictional map](../example/registry.json) is a complete registry example. The [validator](../src/registry.mjs) defines the accepted shape. A draft and a saved review are separate formats.

## A minimal map

Save this as `registry.json` in a private directory. The garden club is fictional. The flag `example: false` opens the map in editing mode.

```json
{
  "version": 1,
  "example": false,
  "rules": [],
  "projects": [
    {
      "id": "project:garden",
      "name": "Garden Club",
      "aliases": ["Seed Swap"],
      "externalIds": [],
      "summary": "Neighbors exchange seeds each spring.",
      "topics": [{"topic": "Event date", "source": "source:calendar"}],
      "receipts": [],
      "limits": ["Do not announce a date without checking the calendar."],
      "questions": ["Has the spring date been confirmed?"],
      "related": []
    }
  ],
  "sources": [
    {"id": "source:calendar", "name": "Club calendar", "location": "Events / Spring"}
  ]
}
```

The same shape is published as a [JSON Schema](registry.schema.json) for editors and other tools. It covers field names and formats. `node kit.mjs check` also verifies references, uniqueness and date order.

All displayed fields are required. Empty arrays are fine except for a project's `topics` and `limits`. Optional fields are listed below. Strings are single lines with no surrounding whitespace. Use UTF-8, double quotes and unique object keys. Unknown fields are rejected.

## Identity and authority

| Field | Contract |
| --- | --- |
| `version`, `example` | Integer `1` and a boolean. A file from a newer kit is refused with a request to update. Example maps open read-only. Use **Build from history** to create your own. |
| `rules` | Strings included in every brief. Put project-specific restrictions in `limits`. |
| `id` | Stable `project:slug` or `source:slug`, up to 100 characters total. Use lowercase ASCII letters, digits and single hyphens between words. Never recycle an ID. |
| `name`, `summary` | The current display name and a short description of a project. A source has a name and a location. |
| `aliases`, `externalIds` | Nicknames can overlap across projects. External IDs are unique among external IDs. An external ID that matches another name still requires a choice. |
| `workspace` | Optional text describing the folder, repo or working area. Moving it leaves the project ID intact. |
| `topics` | Each topic names a question and points to one original source ID. Use a different topic for a different question. A source can serve many projects. Optional `lastVerified` is the date someone last confirmed this source is still the original. `review` lists it once it is older than the review interval. In a guided review, set this date explicitly after checking the authority for this topic. |
| `location`, `mirrorOf` | New reviews recognize equivalent GitHub clone URLs, including `.git` and `.GIT`, ignore web host capitalization and normalize a trailing slash. Paths keep their case. Saved reviews keep their original matching rules when reopened or extended, so source and evidence choices stay attached to the same records. A copy carries `mirrorOf` with the original source ID. Copies can't point to copies or serve as authorities. |
| `receipts` | Dated observations. See below. An empty list makes no claims. |
| `limits`, `questions` | Statements to avoid and unresolved questions to surface. |
| `decisions` | Optional. Questions the owner answered during a review, each with `question`, `answer` and, when known, the `decided` date. They appear in the brief under **Owner decisions** and never count as evidence. |
| `related` | Other project IDs. Store a link once. The explorer shows both directions. |

Lookups normalize Unicode with NFKC, lowercase the string and collapse whitespace. `list` searches substrings. `trace`, `brief` and `evidence` require a unique exact match. Project and source prefixes are reserved. The editor creates an ID once, adds a suffix on collision and offers to retain prior names as aliases.

## Dated observations

```json
{
  "level": "draft",
  "confidence": "primary",
  "claim": "The committee drafted a spring schedule.",
  "source": "source:calendar",
  "reference": "Spring tab, revision 3",
  "occurred": "2026-02-11",
  "checked": "2026-02-14"
}
```

- Choose one of [seven evidence levels](field-guide.md#5-record-what-happened-and-how-you-know). Use `primary`, `provisional` or `superseded` for confidence.
- The source ID must occur in the project's topics. The reference points to the particular record. A source name alone is insufficient.
- Dates use `YYYY-MM-DD`. The check date must be on or after the event. Review flags checks later than the review date. Evidence queries exclude those records.
- The kit trusts the labels you enter. A primary receipt supports only its recorded statement. It does not prove every claim at that level.

## Commands

Run `node kit.mjs --help` from the checkout. Node.js 20+ is required for the CLI only. Paths below are relative to the shell's working directory. Quote paths and names containing spaces.

| Command after `node kit.mjs` | Behavior |
| --- | --- |
| `guide status [--workspace <folder> [--page N]]` | Check progress first. Only at `collect` does the optional workspace get inventoried. A different path used for the last save appears as an unverified `otherCheckout` hint. This command writes nothing. |
| `guide inventory <folder> [--page N]` | List candidates in an explicitly authorized workspace. Returns relative names and local Git markers, including repositories without remotes. `kitFolders` lists likely kit copies separately. Reads only filesystem metadata and saves nothing. |
| `guide` | Start a new contribution and obtain its private input path. |
| `guide gap` | If only the kit is available, record that initial gap once and return a question for the owner. Leaves existing projects and approvals untouched. |
| `guide prompt`, `guide add` | Obtain the history instructions and submit one independent batch. |
| `guide review [--pending]`, `guide answer` | Inspect groups, combine duplicate questions or save replies against a specific revision. See the [answer format](guide.md#how-to-encode-a-reply). |
| `guide preview`, `guide finish --approved <token>` | Inspect the proposed map, ask the returned `ownerQuestion` and wait for explicit approval in chat before saving that exact version. |
| `guide changes [--page N]` | Compare a resolved proposal to the last approval before saving. |
| `guide prune [--keep N] [--confirm <token>]` | Preview old kit-managed files. Deletion requires the exact preview token and owner consent. The current review and last approved map are always protected. |
| `guide brief` | List the projects, aliases and IDs in the last approved map. |
| `guide brief "Owl Club"` | Return one brief from the last approved map, including when another review is underway. |
| `mcp [--home <folder>] [--file <registry.json>]` | Serve the last approved map, or one saved registry, to an [MCP client](agents.md#connect-through-mcp). Read only. |
| `prompt` | Print the same history request as the offline builder. |
| `check-draft <file> [--json]` | Validate one assistant draft and summarize its coverage and project counts. |
| `combine <files...> --out <new-folder>` | Create a self-contained `review.html` for a person to inspect. A directory selects its immediate `*.draft.json` files. |
| `combine <files...> --json` | Print review counts without creating any file. |
| `list [term]` | Show candidate IDs and names. |
| `trace "Owl Club"` | Show the project, relevant sources, evidence, boundaries and related project names. |
| `brief "field/17"` | Write scoped Markdown to standard output. Excludes neighboring project records. |
| `evidence "Owl Club" --level live` | Find primary receipts at exactly this level with check dates up to the cutoff. |
| `review --as-of 2026-04-13 --days 90` | Surface ambiguity, open questions, stale checks, provisional evidence, future dates, unused sources and missing primary evidence. |
| `check` | Validate a map. A valid map may still have review items. |
| `graph` | Print the whole map as nodes and typed edges. |
| `diff --against older.json --file current.json` | Compare by stable ID. Array order is ignored. Newly added or removed entities appear once. Changed receipts appear as a removal and an addition. |
| `init ../my-map` | Create a new folder with an empty offline editor. Open it, add a project, then save JSON into that folder. |
| `build --file ../my-map/registry.json --out ../export-01` | Write an editor containing the map, `graph.json` and `brief-<slug>.md` files. Use a new folder each time. |
| `demo`, `verify` | Regenerate or check the tracked fictional outputs. These commands never take a personal input file. |

The `guide` commands use `~/.agent-ontology-kit` by default. Supply `--home <absolute-directory>` or set `ONTOLOGY_KIT_HOME` to use a different private workspace. The `add` and `answer` subcommands read one JSON object on standard input or via `--file <path>`. Only the assistant needs this protocol. See the [harness guide](guide.md) for recovery, scope and permission checks.

The inventory lists the selected root as `.` if it recognizes a project marker or loose notes. The optional `noteCount` counts likely notes with `.md`, `.markdown`, `.txt`, `.org` or `.rst` extensions without returning their names or reading their contents. It skips hidden files, common instruction files and symlinks. The inventory also considers immediate child folders, skipping the kit, private guide storage, hidden folders, symbolic links and `node_modules`. The `git` flag indicates a `.git` file or directory. A null flag means the marker could not be checked. A folder name alone never creates a project.

Other read commands default to the fictional registry relative to the script. Pass `--file <path>` for your own data. `diff` and `build` require explicit input files. `init` and `build` require an existing parent directory and refuse to overwrite any existing destination.

Use `--json` with `list`, `trace`, `check`, `evidence`, `review` or `diff`. Successful requests exit 0, including an empty search, empty evidence result or a nonempty review queue. Invalid input and failed resolution exit 1 and print an error on standard error. Never interpret success alone as proof of a claim.

`review` and `evidence` default to today's local date. `--as-of` filters checks relative to a date using the current file. It cannot reconstruct a previous version. To examine an earlier decision, keep and compare dated snapshots.

## Graph

```mermaid
flowchart LR
  copy["Friday newsletter"] -->|mirror_of| desk["Booking desk"]
  desk -->|authority_for| walk["Nightjar Walks"]
  log["Form test log"] -->|authority_for| walk
  test["Local test on April 8"] -->|cites| log
  test -->|about| walk
  walk ---|related_to| meal["Lantern Supper"]
```

`authority_for` edges carry a topic and, when set, `lastVerified`. Project and source IDs persist across builds. Receipt node IDs use project and position, so they are local to an export. Compare original registries for history. The graph is a derived view. Reopen the original JSON in the editor.

## Privacy and recovery

The registry, exported HTML and graph are ordinary unencrypted files. An HTML export embeds all records, including unused sources. A brief carries shared rules, workspace and source pointers. A comparison can include removed text. Keep these files out of public repositories, public issue attachments and unapproved chat services.

The editor reads a file into memory. **Save JSON** requests a new download. Check that it completed before closing. Use **Review queue → Compare with older JSON** to compare an earlier download with the current tab without replacing either. To recover a version, open that version's JSON. The kit has no remote backup, permissions system or automatic merge.

[Back to the kit](../README.md) · [Build guide](field-guide.md) · [Agent playbook](agents.md)
