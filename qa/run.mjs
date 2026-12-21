// Runs the fictional browser flows against open-me.html, opened as a local file.
// Needs the playwright package and its Chromium. The kit itself needs neither.
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("..", import.meta.url));
const flows = ["browser", "history"];
const requested = process.argv.slice(2);
if (requested.some(name => !flows.includes(name))) throw new Error("Choose browser or history.");
process.chdir(root);
const browser = await chromium.launch();
let failed = false;
for (const name of requested.length ? requested : flows) {
  const context = await browser.newContext({ acceptDownloads: true });
  try {
    const page = await context.newPage();
    await page.goto(pathToFileURL(root + "open-me.html").href);
    // The same two local function expressions also run with playwright-cli.
    const flow = new Function("return (" + readFileSync(new URL(name + ".js", import.meta.url), "utf8") + ")")();
    console.log(name + ": " + await flow(page));
  } catch (error) {
    failed = true;
    console.error(name + " failed: " + error.message);
  } finally {
    await context.close();
  }
}
await browser.close();
process.exitCode = failed ? 1 : 0;
