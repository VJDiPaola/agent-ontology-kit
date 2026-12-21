import { readFileSync } from "node:fs";

// Both requests share the discovery, extraction and draft-shape sections. Only
// the opening, the delivery step and the final check differ, so an edit to a
// shared section reaches both and neither depends on the other's wording.
const section = name => readFileSync(new URL("prompt/" + name + ".md", import.meta.url), "utf8").replace(/\r\n/g, "\n").trimEnd();
const compose = ({ opening, delivery, closing }) => [
  opening, section("find"), section("extract"), "## " + delivery[0], delivery[1], section("shape"), closing
].join("\n\n") + "\n";

// For any assistant. The owner carries one file to the offline builder.
export const historyPrompt = () => compose({
  opening: "Build a private draft of my project ontology from my history in THIS coding assistant. Do the discovery yourself before asking me questions. Your job is to propose a draft. I will compare it with drafts from other assistants and approve the result.",
  delivery: ["Deliver one file", "Return exactly one UTF-8 JSON object in a downloadable file named after this assistant, ending in .draft.json. If you have authorized local file access, put it in a private folder outside the kit checkout. Never overwrite an existing file, commit it or push it. If file output is unavailable, return only the JSON with no Markdown fences. I can paste it into the offline builder."],
  closing: "Before returning, validate the JSON and check that the project inventory accounts for the work you found. If Agent Ontology Kit is already available, run node kit.mjs check-draft with the local file path and correct any errors. Do not wait for me to fill out a worksheet."
});

// For the guided build. The assistant submits through the local guide itself.
export const guidePrompt = () => compose({
  opening: "Collect this assistant's independent contribution. Follow AGENTS.md and docs/guide.md. Use the folders from guide status --workspace or guide inventory <folder>. Check each authorized local repository and its Git history, even without a remote. Draft from the records without assuming authorship. Account for every candidate before reporting a gap.",
  delivery: ["Save through the local guide", "If starting with only the kit and no accessible project history, run node kit.mjs guide gap, ask its ownerQuestion and wait. Otherwise submit the draft yourself using node kit.mjs guide add by stdin or via a unique private input file. Refer to docs/guide.md. Never ask the owner to handle JSON. Stop after adding a contribution if requested. Otherwise continue the review in chat."],
  closing: "Check your extraction against the available inventory and repair any validation errors."
});
