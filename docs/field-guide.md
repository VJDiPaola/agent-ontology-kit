# How I built my agent ontology

I wanted to stop correcting the same mistakes in different places. A project could have one name in a chat, another in a folder and a third on a repository. A useful prototype could turn into a “launch” when a later assistant summarized it. Keeping longer notes didn't answer the question I kept coming back to. **Which record gets to settle this?**

I asked each of my three coding assistants to look back through the full history of our work together. Each drafted its own ontology independently. One was good at keeping a registry of names. Another captured operating rules and the boundaries around claims. The third reconstructed what happened from dated records and flagged conflicts for review. I compared the drafts together, answered the questions they couldn't settle, added the work they'd missed and froze the predecessors.

One mistake survived the first pass. Some instructions still pointed at an old registry, so new information kept landing in the wrong place. The cutover mattered as much as the schema.

This kit starts smaller than my personal system. The working unit is one project, the names people use for it, the sources that answer particular questions and the evidence behind a statement. All examples below are fictional.

## 1. Ask each assistant for its own account

Paste the [two-line request](../README.md#start-in-chat) into your coding assistant. It pairs the instructions link with **“Build my ontology.”** For a second or third assistant, ask each to add an independent account of its work before your first assistant compares the drafts. You can also [review the drafts in a browser](build-from-history.md).

I use a question I'd actually ask to test whether the combined map helps.

> Can I tell the neighborhood list that Owl Club is taking bookings?

If the work happened outside accessible records, use [a short interview](agents.md#interview-me) to fill that gap.

## 2. Check what the assistants could see

I started by listing the systems I had used and the dates they covered. A chat export, a repository and a spreadsheet each capture different parts of the story. Gaps stay visible when you record what you checked and what you left out.

Here is a complete first pass for the example.

| Material reviewed | What it contributes | What it leaves open |
| --- | --- | --- |
| Old project note, April 2 | “Owl Club” became “Nightjar Walks.” Old ID `field/17`. | Current booking status |
| Test log, run 17, April 8 | Three fictional guests completed a local test. Checked April 9. | Public access or real guests |
| Friday newsletter, April 10 | The organizer wrote “open soon.” | Whether reservations opened |
| Organizer's workbook, Walks tab | This is where the organizer changes availability. | Current contents haven't been checked |

Excluded from the exercise are guest names, contact details and the rest of the workbook. A short pointer to the relevant row is enough. Never paste a whole chat archive into a service to answer one question.

Open **What each assistant checked**. Look for a missing time period, an inaccessible collection or a project known under an older name. Use **Add a project everyone missed** only for work the drafts didn't recover.

## 3. Separate a thing from its names and its location

In the example, the project stays `project:nightjar` even if the folder moves. The workspace field tells a person where to work. `Owl Club` is an alias. `field/17` is a key from an earlier system. If two folders claim to be the same codebase, check the repository origin before merging their histories.

A name collision is useful information. Both the walk and the supper use `Lantern`. Keeping that ambiguity forces a choice. A global find-and-replace would erase the distinction.

**Try it.** Search `Lantern`, then select `project:supper`. The attendance record belongs to the supper. It cannot prove that anyone booked a walk.

## 4. Give each question one place to check

In **Resolve**, a topic describes the question, such as “Booking status.” A source tells you where someone can settle it. Choose the original when the assistants disagree. If none of their suggestions is right, use **Add or replace a source**.

In the practice review, the planning assistant already identified the Friday newsletter as a copy. Keep it with the booking desk. If nobody can settle a question, leave it open. A project without a known original can stay in the saved review until someone can verify it.

This is how I keep a registry small. Availability, counts, prices and deadlines stay in the systems that change them. A dated observation belongs in the evidence trail. A current answer requires a current check.

## 5. Record what happened and how you know

A **receipt** is one dated observation with a reference someone can follow. Pick a level for the specific statement you want to make.

| Level | A record that could support it | What still needs its own evidence |
| --- | --- | --- |
| `idea` | A note proposing an evening walk | A draft form |
| `draft` | A form design ready to review | A passing test |
| `local` | A saved run with test guests | A deployment |
| `deployed` | A deployment record for that version | A working experience |
| `live` | A dated check of the running form | Use by intended guests |
| `adopted` | A real group used the form | A measured improvement |
| `impact` | A defined metric, baseline and comparison period | A causal explanation |

These are separate evidence categories. A later level never manufactures a missing earlier record. A live page may still say reservations are closed.

**Confidence is a separate choice.** Use `primary` when you checked the original. A secondhand claim is `provisional`. When a newer decision replaces an old one, keep the old record as `superseded`. The kit can check dates and links. Only a person with access to the evidence can judge whether a sentence is true.

## 6. Cut over without losing history

For a guided build, ask each authorized assistant to use the last approved brief for the same project. Try an old name too. The assistant should be able to find the approved version while the next review is underway. Ask it to show you what changed before you approve an update.

If you maintain your own registry files, these are the steps I use.

1. Save a dated backup of the records you started from. Resolve overlapping IDs and keep useful old IDs as lookup keys.
2. Confirm one current JSON file. Store it in a private place. Have collaborators agree who updates it.
3. Point every assistant, saved prompt and maintenance script at that file. Replace old write instructions. Keep predecessor maps read-only.
4. Run the [acceptance checks](agents.md#test-a-fresh-chat) in a new conversation. Try the old names too.
5. Make one harmless change. Save and reopen the file, regenerate the brief and check that every assistant reads the same revision. Retire the old write path only when this works.

The browser downloads a new file each time. If the browser appends `(1)` to the name, verify the new version before replacing your private working copy. The kit has no sync or conflict-resolution service.

## 7. Review when a fact changes

Say **“Continue my ontology”** after a rename, launch or disagreement, or open **Review queue** in the browser. A 90-day flag is a reminder to recheck a current claim. Historical observations don't expire on day 91. Resolve a question by saving what you found and where you found it. Advance the check date only after reading the source again.

As the map grows, split a concept into its own record when it has a separate identity and can change independently. My private version distinguishes people, organizations, workspaces, projects and releases. This starter deliberately leaves people and organizations out. For many projects, names, authorities and dated evidence are enough.

[Back to the kit](../README.md) · [Agent playbook](agents.md) · [Reference](reference.md)
