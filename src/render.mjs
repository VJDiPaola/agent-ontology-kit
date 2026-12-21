import { readFileSync } from "node:fs";
import { historyPrompt } from "./prompt.mjs";

const read = file => readFileSync(new URL(file, import.meta.url), "utf8").replace(/\r\n/g, "\n");

export { historyPrompt };

export function render(registry, session = null) {
  // Embed data separately from code. A pasted name must never terminate the script element.
  const data = JSON.stringify(registry).replaceAll("<", "\\u003c");
  const examples = registry.example ? ["studio", "notebook", "planner"].map(name =>
    JSON.parse(read("../example/drafts/" + name + ".draft.json"))) : [];
  const starter = JSON.stringify({ prompt: historyPrompt(), examples, session }).replaceAll("<", "\\u003c");
  const modules = ["registry.mjs", "brief.mjs", "editor.mjs", "map.mjs", "intake.mjs", "history-ui.mjs", "app.mjs"];
  const scripts = "const historyKit = " + starter + ";\n" + modules.map(file =>
    read(file).replace(/^import \{[^\n]+\} from "\.\/(?:registry|editor)\.mjs";\n/gm, "")).join("\n");
  const page = read("page.html");
  const blocks = { CSS: read("style.css") + read("history.css"), DATA: data, JS: scripts };
  return page.replace(/<!-- (CSS|DATA|JS) -->/g, (_, name) => blocks[name]);
}
