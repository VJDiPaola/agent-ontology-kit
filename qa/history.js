async page => {
  const errors = [];
  const assert = (ok, message) => { if (!ok) throw new Error(message); };
  const click = name => page.getByRole("button", { name, exact: true }).click();
  const history = page.getByRole("dialog", { name: "Build from history" });
  const upload = () => history.locator("input[type=file]");
  const field = name => history.getByLabel(name, { exact: true });
  const focused = control => control.evaluate(el => el === document.activeElement);
  const check = () => history.getByRole("checkbox", { name: /I reviewed the matches/ }).check();
  const download = async name => {
    const next = page.waitForEvent("download");
    await click(name);
    return await (await next).path();
  };
  const fits = async width => {
    await page.setViewportSize({ width, height: width >= 768 ? 920 : 760 });
    const overflow = await history.evaluate(el => [el, ...el.querySelectorAll("#history-body,.bar,#history-steps")].some(
      box => box.scrollWidth > box.clientWidth + 1));
    assert(!overflow, "Dialog overflow at " + width);
  };
  page.setDefaultTimeout(5000);
  page.on("pageerror", e => errors.push(e.message));
  page.on("request", r => { if (/^https?:/.test(r.url())) errors.push(r.url()); });
  await page.reload();
  await click("Build from history");
  await fits(320);
  const practice = history.getByRole("button", { name: "Try three sample drafts →" });
  for (const [width, height] of [[1366, 768], [390, 844], [320, 660], [320, 568]]) {
    await page.setViewportSize({ width, height });
    assert(await practice.evaluate(button => {
      const pane = document.getElementById("history-body").getBoundingClientRect();
      const rect = button.getBoundingClientRect();
      return rect.height > 0 && rect.top >= pane.top && rect.bottom <= pane.bottom &&
        rect.left >= pane.left && rect.right <= pane.right;
    }), "Practice should be visible without scrolling at " + width + "×" + height);
  }
  await history.getByText("Read the request", { exact: true }).click();
  const request = await field("Guided build request").inputValue();
  assert(request === "https://github.com/VJDiPaola/agent-ontology-kit/blob/main/AGENTS.md\nBuild my ontology", "Wrong two-line kickoff");
  assert(!request.includes("JSON"), "Guided build should not require a file transfer");
  for (const width of [1360, 390, 320]) {
    await fits(width);
    assert(await field("Guided build request").evaluate(e => e.scrollHeight <= e.clientHeight + 1 &&
      e.scrollWidth <= e.clientWidth + 1), "Clipped chat request at " + width);
  }
  await click("Copy chat request");
  await history.getByRole("button", { name: /Request copied|Selected · use your copy shortcut/ }).waitFor();
  await fits(1360);
  const prompt = await history.locator(".prompt-box[readonly]").inputValue();
  const draft = JSON.parse(prompt.match(/```json\n([\s\S]+?)\n```/)[1]);
  await click("Try three sample drafts →");
  await history.getByText("4 proposals → 2 projects").waitFor();
  await fits(360);
  assert(await history.getByRole("combobox", { name: "Proposed name" }).inputValue() === "Nightjar Walks", "Unexpected name");
  await click("Keep these separate");
  await history.getByText("4 proposals → 4 projects").waitFor();
  // An alias alone must trigger a decision, never an automatic join.
  for (const join of [false, true]) {
    await page.reload();
    await click("Build from history");
    const alias = JSON.parse(JSON.stringify(draft));
    alias.projects.push({ name: "Seed Swap", summary: "A second report.", reference: "Earlier notes",
      sources: [{ topic: "Organizers", name: "Roster", location: "Desk / Volunteers" }] });
    await history.getByText("Paste JSON instead").click();
    await field("Draft JSON").fill(JSON.stringify(alias));
    await click("Add pasted draft");
    await click("Compare drafts →");
    await history.getByText("2 proposals → 2 projects").waitFor();
    await click("Confirm groups & review →");
    await fits(320);
    await click(join ? "Same project. Join them" : "Different projects");
    await click("Review all →");
    await history.getByText("Review your map", { exact: true }).waitFor();
    assert(await history.locator(".final-project").count() === (join ? 1 : 2), "Former-name review lost the owner's choice");
  }
  await page.reload();
  await click("Build from history");
  await upload().setInputFiles(["example/drafts/notebook.draft.json", "example/drafts/studio.draft.json", "example/drafts/planner.draft.json"]);
  await click("Compare drafts →");
  await click("Confirm groups & review →");
  // A long project option must not widen Resolve when the viewport shrinks.
  const projectPicker = history.getByRole("combobox", { name: "Review project", exact: true });
  for (const width of [1360, 390, 320, 1360]) {
    await fits(width);
    assert(await projectPicker.evaluate(control => {
      const label = control.closest("label");
      return label.scrollWidth <= label.clientWidth + 1 && control.offsetWidth <= label.clientWidth + 1;
    }), "Project picker overflow at " + width);
  }
  await click("Review all →");
  assert(!await history.getByRole("checkbox", { name: /I reviewed/ }).count(), "Unresolved approval");
  await click("Resolve");
  const desk = history.getByRole("radio", { name: "Booking desk" });
  await desk.press("Space");
  assert(await desk.isChecked() && await focused(desk), "Lost focus after selecting the original");
  await page.keyboard.press("Tab");
  assert(await desk.evaluate(el => el.closest(".source-choice").querySelector("input[type=date]") === document.activeElement),
    "Tab should reach the selected source's verification date");
  await history.getByRole("textbox", { name: /newsletter says/ }).fill("The organizer will confirm later.");
  const saved = await download("Save review");
  await page.reload();
  await click("Build from history");
  await upload().setInputFiles(saved);
  await click("Confirm groups & review →");
  await click("Review all →");
  await history.getByText(/The organizer will confirm later/).waitFor();
  await click("Open practice map");
  assert((await history.getByRole("alert").innerText()).includes("Confirm"), "Missing approval gate");
  await check();
  await click("Open practice map");
  assert(await page.getByText("Fictional example", { exact: true }).isVisible(), "Practice map lost its label");
  await click("Get agent brief ↗");
  const brief = await page.getByLabel("Markdown brief").inputValue();
  assert(brief.includes("The organizer will confirm later") && brief.includes("Provisional") && brief.includes("Copy only"), "Lost decisions");
  await page.keyboard.press("Escape");

  // Resolve two proposed originals without moving observations or creating another draft.
  await page.reload();
  await click("Build from history");
  const dispute = JSON.parse(JSON.stringify(draft));
  dispute.projects[0].sources.push({ topic: "Event date", name: "Door display", location: "Club / Entrance" });
  await history.getByText("Paste JSON instead").click();
  await field("Draft JSON").fill(JSON.stringify(dispute));
  await click("Add pasted draft");
  await click("Compare drafts →");
  await click("Confirm groups & review →");
  await history.getByRole("radio", { name: "Club calendar" }).check();
  await field("Last verified as the original (optional)").fill("2026-04-14");
  const observation = history.getByRole("combobox", { name: "Use this observation?", exact: true });
  await observation.focus();
  await observation.selectOption("primary");
  assert(await focused(observation), "Lost focus after changing evidence");
  await page.keyboard.press("Tab");
  const reread = field("Date you reread the original");
  assert(await focused(reread), "Tab should reach the evidence reread date");
  await reread.fill("2026-04-13");
  const copy = history.getByRole("checkbox", { name: "Keep Door display as a copy of Club calendar" });
  await copy.press("Space");
  assert(await copy.isChecked() && await focused(copy), "Lost focus after selecting a copy");
  await field("Has the spring date been confirmed?").fill("Private review reply.");
  await history.getByRole("checkbox", { name: "Include this answer in the map" }).uncheck();
  await history.getByText("Add or edit questions", { exact: true }).click();
  const keep = "When does registration close?", duplicate = "What is the registration deadline?";
  await field("Additional questions, one per line").fill(keep + "\n" + duplicate);
  await click("Apply questions");
  const combine = async () => {
    await history.getByText("Combine duplicate questions", { exact: true }).click();
    const submit = history.getByRole("button", { name: "Combine questions", exact: true });
    const wording = history.getByRole("combobox", { name: "Keep this wording", exact: true });
    const other = history.getByRole("combobox", { name: "Other wording for the same question", exact: true });
    await wording.selectOption({ label: keep });
    await other.selectOption({ label: keep });
    assert(await submit.isDisabled(), "Combined a question with itself");
    await other.selectOption({ label: duplicate });
    await fits(320);
    await submit.click();
    await history.getByText("Also asked as “" + duplicate + "”", { exact: true }).waitFor();
    assert(!await field(duplicate).count() && await field(keep).count() === 1, "Duplicate remained editable");
    assert(await field("Has the spring date been confirmed?").inputValue() === "Private review reply.", "Lost private reply");
  };
  await combine();
  await click("Separate again · " + duplicate);
  await field(duplicate).waitFor();
  await combine();
  const joined = await download("Save review");
  await page.reload();
  await click("Build from history");
  await upload().setInputFiles(joined);
  await click("Confirm groups & review →");
  await history.getByText("Also asked as “" + duplicate + "”", { exact: true }).waitFor();
  await fits(320);
  await click("Review all →");
  await history.getByText(/1 open question\b/).waitFor();
  assert(!(await history.innerText()).includes(duplicate), "Duplicate leaked into approval");
  await history.getByText(/Copy only · Door display/).waitFor();
  await history.getByText(/Last verified 2026-04-14/).waitFor();
  await history.getByText(/When does registration close\? · Open/).waitFor();
  await history.getByText(/Kept in review only/).waitFor();
  await fits(1360);
  await check();
  await click("Open practice map");
  await click("Get agent brief ↗");
  const corrected = await page.getByLabel("Markdown brief").inputValue();
  assert(corrected.includes("last verified 2026-04-14") && corrected.includes("2026-04-13"), "Separate source and evidence dates");
  assert(corrected.includes("Door display") && corrected.includes("When does registration close?") &&
    !corrected.includes("Private review reply.") && !corrected.includes(duplicate), "Copy, open question or private reply in approved brief");
  await page.keyboard.press("Escape");

  // Private-file branch, still using only fictional fixtures.
  await page.reload();
  await click("Build from history");
  await history.getByText("Paste JSON instead").click();
  await field("Draft JSON").fill("{}");
  await click("Add pasted draft");
  assert((await history.getByRole("alert").innerText()).includes("missing"), "Invalid input accepted");
  draft.example = false;
  await field("Draft JSON").fill(JSON.stringify(draft));
  await click("Add pasted draft");
  await click("Compare drafts →");
  await history.getByText("Add a project everyone missed").click();
  await field("Project name").fill("Community library");
  await field("What was missing?").fill("A map of local reading groups.");
  await click("Add missing project");
  await click("Confirm groups & review →");
  await field("Topic").fill("Membership");
  await field("Source name").fill("Membership ledger");
  await field("Where to check").pressSequentially("Library / Desk");
  assert(await field("Where to check").inputValue() === "Library / Desk", "Search shortcut interrupted editing");
  await click("Review all →");
  await fits(375);
  await check();
  const map = await download("Approve & save JSON");
  await page.reload();
  await page.locator("#upload").setInputFiles(map);
  await page.getByRole("heading", { name: "Garden Club" }).waitFor();
  await page.getByRole("button", { name: /Community library/ }).click();
  await page.getByRole("heading", { name: "Membership ledger" }).waitFor();
  assert(!await page.getByText("Nightjar Walks", { exact: true }).count(), "Example leak");
  await page.setViewportSize({ width: 1360, height: 920 });
  await page.reload();
  assert(!errors.length, errors.join("\n"));
  return "History collection, grouping, source choice, answer recovery, human addition, approval and saved-map import passed.";
}
