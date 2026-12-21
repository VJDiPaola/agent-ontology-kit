// All drafts and owner decisions stay in the tab until the user saves a file.
function setupHistory() {
  const dialog = byId("history"), body = byId("history-body"), bar = byId("history-actions");
  const error = byId("history-error"), steps = byId("history-steps");
  let session = historyKit.session ? validateReview(historyKit.session) : null;
  let phase = session ? 1 : 0;
  let pending = false;
  let activeKey = "";
  const h = (text, tag = "h3") => element(tag, text);
  const note = text => element("p", text, "help");
  const pill = (text, warm = false) => element("span", text, "tag" + (warm ? " amber" : ""));
  const plural = (n, noun) => n + " " + noun + (n === 1 ? "" : "s");
  const demo = () => session?.drafts[0]?.example;
  const start = byId("start");
  const fail = e => { error.textContent = e.message; };
  const touch = () => { pending = true; error.textContent = ""; };
  function action(text, handler, style) {
    return button(text, async () => {
      try { error.textContent = ""; await handler(); }
      catch (e) { fail(e); }
    }, style);
  }
  function disclosure(title, ...children) {
    const box = element("details");
    box.append(h(title, "summary"), ...children);
    return box;
  }
  function check(text, value, update, id) {
    const el = element("input");
    el.type = "checkbox";
    if (id) el.id = id;
    el.checked = value;
    el.onchange = () => update(el.checked);
    const wrap = element("label", undefined, "tick");
    wrap.append(el, element("span", text));
    return wrap;
  }
  function set(key, value) {
    session.choices[key] = value;
    touch();
  }
  function saveReview() {
    download("history.review.json", JSON.stringify(session, null, 2) + "\n", "application/json");
    pending = false;
    error.textContent = "Check your downloads for history.review.json. It includes the drafts and your decisions.";
  }
  function clear() {
    if (!confirm("Clear the drafts and decisions in this tab? Your map and downloaded files stay unchanged.")) return;
    session = null;
    pending = false;
    activeKey = "";
    show(0);
  }
  function show(n, preserveScroll = false) {
    phase = n;
    const scroll = preserveScroll ? body.scrollTop : 0;
    // A decision can rebuild the form and insert the next field just after it.
    const focusId = preserveScroll && document.activeElement?.id;
    body.replaceChildren();
    error.textContent = "";
    steps.replaceChildren();
    ["Collect", "Match", "Resolve", "Approve"].forEach((name, i) => {
      const step = group("stage", element("span", String(i + 1)), element("span", name));
      if (n === i) step.setAttribute("aria-current", "step");
      if (n > i) step.classList.add("past");
      steps.append(step);
    });
    bar.replaceChildren();
    if (session) {
      bar.append(action("Save review", saveReview, "text save-review"));
      if (demo()) body.append(pill("Fictional practice"));
    }
    [collect, match, resolveProjects, finish][n]();
    if (!dialog.open) dialog.showModal();
    body.scrollTop = scroll;
    if (!preserveScroll) body.focus({ preventScroll: true });
    else if (focusId) byId(focusId)?.focus();
  }
  function coverage() {
    const box = group("coverage");
    for (const d of session.drafts) {
      const item = group("batch", group("row", h(d.assistant, "strong"), pill(plural(d.projects.length, "proposal"))));
      const replacement = session.replacements?.find(r => r.from === d.assistant);
      if (replacement) item.append(note("Replaced by " + replacement.to + ". Preserved for reference only."));
      for (const text of d.reviewed) item.append(element("p", text));
      for (const text of d.gaps) item.append(element("p", "Gap · " + text, "gap"));
      box.append(item);
    }
    return box;
  }
  function ingest(documents) {
    if (!documents.length) return;
    const saved = documents.find(d => d?.format === reviewFormat);
    if (saved) {
      if (documents.length !== 1) throw new Error("Open a saved review by itself.");
      validateReview(saved);
      analyzeReview(saved);
      if (session && !confirm("Replace the review in this tab with the saved review?")) return;
      session = saved;
      pending = false;
      activeKey = "";
      return show(1);
    }
    const incoming = documents.map(validateDraft);
    session = extendReview(session, incoming);
    touch();
    show(0);
    body.scrollTop = body.scrollHeight;
  }
  async function addFiles(list) {
    const documents = await Promise.all(Array.from(list).map(async file => {
      try {
        const item = parseDocument(await file.text());
        if (item?.format !== reviewFormat) validateDraft(item);
        return item;
      } catch (e) { throw new Error(file.name + " / " + e.message); }
    }));
    ingest(documents);
  }
  function collect() {
    if (!session) {
      const request = element("textarea", undefined, "chat-request");
      request.readOnly = true;
      request.value = "https://github.com/VJDiPaola/agent-ontology-kit/blob/main/AGENTS.md\nBuild my ontology";
      request.setAttribute("aria-label", "Guided build request");
      const preview = disclosure("Read the request", request);
      const copy = action("Copy chat request", async () => {
        try {
          await navigator.clipboard.writeText(request.value);
          copy.textContent = "Request copied";
        } catch {
          preview.open = true;
          request.focus();
          request.select();
          copy.textContent = "Selected · use your copy shortcut";
        }
      }, "primary");
      copy.prepend(icon(glyphs.file));
      body.append(group("chat-start",
        group("row", group("practice-copy", element("div", "Guided build  /  In chat", "eyebrow"),
          h("Build my ontology"), note("Open a folder your assistant may read. Paste the request in chat.")), copy),
        preview));
      if (historyKit.examples.length) {
        const trial = action("Try three sample drafts →", () => {
          session = startReview(structuredClone(historyKit.examples));
          show(1);
        });
        body.append(group("practice row", group("practice-copy", h("Fictional example", "strong"),
          note("Who can confirm a booking?")), trial));
      }
    }
    body.append(h(session ? "Add another draft" : "Compare your own drafts in this browser", "h4"));
    const text = element("textarea", undefined, "prompt-box");
    text.readOnly = true;
    text.value = historyKit.prompt;
    text.setAttribute("aria-label", "History prompt");
    const preview = disclosure("Read the prompt", text);
    const copy = action("Copy history prompt", async () => {
      try {
        await navigator.clipboard.writeText(text.value);
        copy.textContent = "Prompt copied";
      } catch {
        preview.open = true;
        text.focus();
        text.select();
        copy.textContent = "Selected · use your copy shortcut";
      }
    });
    copy.prepend(icon(glyphs.file));
    const left = group("intake-card", element("div", "01  /  In each assistant", "eyebrow"),
      h("Request a draft", "h4"), note("Paste this in a fresh session. It asks for projects, sources, evidence and gaps across the full accessible history."), copy, preview);
    const picker = element("input");
    picker.type = "file";
    picker.multiple = true;
    picker.hidden = true;
    picker.accept = ".json,application/json";
    picker.setAttribute("aria-label", "Draft files or one saved review");
    picker.onchange = async () => {
      try { await addFiles(picker.files); } catch (e) { fail(e); }
      picker.value = "";
    };
    const paste = element("textarea", undefined, "prompt-box");
    paste.placeholder = "Paste one JSON object";
    paste.setAttribute("aria-label", "Draft JSON");
    const pasted = disclosure("Paste JSON instead", paste, action("Add pasted draft", () => {
      const input = paste.value.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
      ingest([parseDocument(input)]);
    }));
    const chooseFiles = action("Choose draft files", () => picker.click());
    chooseFiles.prepend(icon(glyphs.folder));
    const right = group("intake-card upload-card", element("div", "02  /  In this tab", "eyebrow"),
      h("Bring the drafts together", "h4"), note("Drop .draft.json files here, choose several at once or reopen one saved review."), chooseFiles, picker, pasted);
    right.ondragover = event => { event.preventDefault(); right.classList.add("drag"); };
    right.ondragleave = () => right.classList.remove("drag");
    right.ondrop = async event => {
      event.preventDefault();
      right.classList.remove("drag");
      try { await addFiles(event.dataTransfer.files); } catch (e) { fail(e); }
    };
    body.append(group("history-grid", left, right));
    if (session) {
      body.append(group("row", h("History coverage"), action("Clear drafts", clear, "text")), coverage());
      bar.append(action("Compare drafts →", () => show(1), "primary"));
    } else {
      bar.append(action("Enter a project manually", () => {
        if (dirty && !confirm("Start a new map after you create this project? The current tab has unsaved changes.")) return;
        dialog.close();
        projectEditor(blank(), null, panel, commit);
      }, "text"), action("Close", () => dialog.close()));
    }
    body.append(note("This page never reads your accounts or sends data. Your assistants use their own access and privacy settings. Keep all files private."));
  }
  function moveButton(row) {
    const move = action("Change group", () => {
      const entries = [["", "Choose a destination"], ["separate", "Keep as its own project"], ["omit", "Leave out of this map"]];
      for (const group of reviewGroups(session)) {
        if (group.rows.some(r => r.index === row.index)) continue;
        const first = group.rows[0];
        entries.push([String(first.index), "Join " + first.name + " · " + first.assistant]);
      }
      const target = choice("Move " + row.name, entries);
      target.input.onchange = () => {
        if (!target.read()) return;
        moveProposal(session, row.index, /^\d+$/.test(target.read()) ? Number(target.read()) : target.read());
        touch();
        show(1, true);
      };
      move.replaceWith(target.node);
      target.input.focus();
    }, "text");
    return move;
  }
  function addMissing() {
    const name = field("Project name");
    const summary = field("What was missing?");
    const save = action("Add missing project", () => {
      const used = new Set(session.drafts.map(d => normalize(d.assistant)));
      let n = session.drafts.length + 1;
      while (used.has(normalize("Owner addition " + n))) n++;
      const assistant = "Owner addition " + n;
      const draft = validateDraft({ format: draftFormat, assistant, reviewed: ["Owner correction during review"],
        gaps: [], example: demo(), projects: [{ name: name.read(), summary: summary.read(), reference: "Owner correction" }] });
      const next = { ...session, drafts: [...session.drafts, draft], assignment: [...session.assignment, session.assignment.length] };
      session = validateReview(next);
      touch();
      show(1, true);
    });
    return disclosure("Add a project everyone missed", name.node, summary.node, save);
  }
  function match() {
    const groups = reviewGroups(session);
    const rows = candidates(session.drafts);
    const merged = groups.filter(g => g.rows.length > 1);
    const singles = groups.filter(g => g.rows.length === 1);
    body.append(h(plural(rows.length, "proposal") + " → " + plural(groups.length, "project")),
      note("Check the matches suggested by project names and external IDs. If two proposals describe the same work under different names, use Change group to join them."),
      disclosure("What each assistant checked", coverage()));
    const preview = analyzeReview(session);
    const ambiguous = distinct(preview.plans.flatMap(p => p.shared));
    if (ambiguous.length) {
      const warnings = ambiguous.map(name => {
        const hits = preview.plans.filter(p => p.shared.some(s => normalize(s) === normalize(name)));
        return note("“" + name + "” appears in " + hits.map(p => p.title).join(" · ") + ".");
      });
      body.append(disclosure("Shared names kept separate (" + warnings.length + ")", ...warnings));
    }
    function proposal(row) {
      const item = group("observation", group("row", h(row.name, "strong"), moveButton(row)),
        note(row.assistant + " · " + row.reference), element("p", row.summary));
      const labels = [...(row.aliases ?? []), ...(row.externalIds ?? [])];
      if (labels.length) item.append(note("Also called " + labels.join(" · ")));
      if (row.workspace) item.append(note("Workspace · " + row.workspace));
      return item;
    }
    for (const cluster of merged) {
      const plan = projectPlan(cluster, session.choices);
      const box = group("intake-card", groupHeader("Same project?", pill(plural(cluster.rows.length, "proposal"))));
      const names = [...new Set([plan.title, ...cluster.rows.map(r => r.name)])];
      if (names.length > 1) {
        const preferred = choice("Proposed name", names.map(name => [name, name]), plan.title);
        preferred.input.onchange = () => {
          set(cluster.key + "/name", preferred.read());
          set(cluster.key + "/aliases", distinct([...plan.aliases, ...names]).filter(s => normalize(s) !== normalize(preferred.read())).join("\n"));
        };
        box.append(preferred.node, note("Keep the other names as aliases. You can revise these on the next screen."));
      }
      box.append(...cluster.rows.map(proposal));
      box.append(action("Keep these separate", () => {
        for (const row of cluster.rows) moveProposal(session, row.index, "separate");
        touch();
        show(1, true);
      }, "text"));
      if (merged.length > 4) body.append(disclosure(plan.title + " · " + plural(cluster.rows.length, "proposal"), box));
      else body.append(box);
    }
    if (singles.length) {
      const separate = disclosure(plural(singles.length, "standalone project"), ...singles.map(g => proposal(g.rows[0])));
      separate.open = singles.length <= 4;
      body.append(separate);
    }
    const retired = new Set(session.replacements?.map(link => link.from));
    const omitted = rows.flatMap((r, i) => session.assignment[i] < 0 && !retired.has(r.assistant) ? [proposal({ ...r, index: i })] : []);
    if (omitted.length) body.append(disclosure(plural(omitted.length, "proposal") + " left out", ...omitted));
    body.append(addMissing(), note("Changing a group starts fresh decisions for that combination. Save your review before reorganizing it."));
    bar.append(action("Back", () => show(0)), action("Confirm groups & review →", () => {
      if (!groups.length) throw new Error("No included projects. Add a draft, restore a proposal or enter missing work.");
      for (const g of merged) set(g.key + "/identity", "yes");
      activeKey = "";
      show(2);
    }, "primary"));
  }
  function groupHeader(title, status) {
    return group("row", h(title, "h4"), status);
  }
  function inputFor(key, label, value, multiline = false, placeholder = "") {
    const f = field(label, multiline ? value : value ?? "", placeholder, multiline ? "lines" : "text");
    if (Object.hasOwn(session.choices, key)) f.input.value = session.choices[key];
    f.input.oninput = () => set(key, f.input.value);
    return f;
  }
  function editPlan(plan) {
    const key = plan.key + "/";
    const name = inputFor(key + "name", "Project name", plan.title);
    const summary = inputFor(key + "summary", "Summary", plan.summary);
    const aliases = inputFor(key + "aliases", "Other names, one per line", plan.aliases, true);
    const ids = inputFor(key + "ids", "External IDs, one per line", plan.externalIds, true);
    const workspace = inputFor(key + "workspace", "Workspace", plan.workspace);
    const limits = inputFor(key + "limits", "Claim limits, one per line", plan.limits, true);
    const reports = plan.rows.map(r => {
      const source = group("observation", h(r.assistant, "strong"), note(r.reference), element("p", r.name + " · " + r.summary));
      const buttons = group("buttons");
      for (const [field, text, value] of [[name, "Use name", r.name], [summary, "Use summary", r.summary], [workspace, "Use workspace", r.workspace]]) {
        if (!value) continue;
        const use = action(text, () => {
          if (field === name) {
            aliases.input.value = distinct([...aliases.read(), name.read()]).filter(s => normalize(s) !== normalize(value)).join("\n");
            aliases.input.oninput();
          }
          field.input.value = value;
          field.input.oninput();
          use.textContent = "Applied";
        }, "text");
        buttons.append(use);
      }
      if (r.workspace) source.append(note("Workspace · " + r.workspace));
      source.append(buttons);
      return source;
    });
    const info = disclosure("Compare names, descriptions and workspaces", ...reports,
      name.node, summary.node, workspace.node, aliases.node, ids.node);
    info.open = plan.issues.some(s => /External ID|lookup labels|name, summary/.test(s));
    return [info, limits.node];
  }
  function topicCard(plan, t) {
    const keyOf = locationKey(session);
    const pickKey = plan.key + "/" + t.field;
    const multiple = t.options.length > 1;
    const card = group("topic-card", groupHeader(t.topic, pill(multiple ? "Sources disagree" : "Original source", multiple)));
    if (multiple) card.append(note("Choose one original. Observations from the other options stay in the private review."));
    for (const [i, option] of t.options.entries()) {
      const optionKey = pickKey + "/" + i;
      const isSelected = t.pick === String(i);
      const item = group("source-choice" + (isSelected ? " picked" : ""));
      if (multiple) {
        const radio = element("input");
        radio.type = "radio";
        radio.name = pickKey;
        radio.id = "source-" + optionKey;
        radio.checked = isSelected;
        radio.onchange = () => { set(pickKey, String(i)); show(2, true); };
        const label = element("label", undefined, "tick");
        label.append(radio, h(option.name, "strong"));
        item.append(label);
      } else item.append(h(option.name, "strong"));
      item.append(note(option.location));
      const copies = t.options.filter(other => other.copies.some(c => keyOf(c.location) === keyOf(option.location)));
      if (copies.length) item.append(element("p", "Listed as a copy of " + copies.map(other => other.name).join(", ") + ".", "gap"));
      for (const origin of option.origins) item.append(note(origin.assistant +
        (origin.sourceReference ? " · " + origin.sourceReference : " · Project record · " + origin.projectReference) +
        (origin.topic !== t.topic ? " · " + origin.topic : "") +
        (origin.name !== option.name ? " · " + origin.name : "")));
      if (isSelected && !t.custom) {
        const when = inputFor(optionKey + "/verified", "Last verified as the original (optional)", option.lastVerified);
        when.input.type = "date";
        when.input.max = localDate();
        item.append(when.node);
      }
      if (isSelected && option.copies.length) {
        const text = option.copies.map(c => c.name + " / " + c.location).join(" · ");
        const key = optionKey + "/copies";
        item.append(check("Include copies · " + text, option.includeCopies,
          value => { set(key, value ? "yes" : "no"); show(2, true); }, "copies-" + optionKey));
      }
      if (t.selected && !isSelected && (option.copyOf || !t.selected.copies.some(c => keyOf(c.location) === keyOf(option.location)))) {
        item.append(check("Keep " + option.name + " as a copy of " + t.selected.name, Boolean(option.copyOf),
          value => { set(optionKey + "/copy-of", value ? t.pick : ""); show(2, true); }, "copy-of-" + optionKey));
      }
      for (const e of option.evidence) {
        const verdict = e.pick === "primary" ? "Primary" : e.pick === "skip" ? "Left out" : "Provisional";
        const row = group("observation", group("tags", pill(e.level), pill(e.conflict ? "Conflicting evidence" : verdict, e.conflict)),
          element("p", e.claim), note(e.origins.join(", ") + " · " + e.reference + " · " + e.occurred + " · Checked " + e.checked));
        if (isSelected) {
          const field = choice("Use this observation?", [["", "Choose"], ["provisional", "Keep as provisional"],
            ["primary", "Primary record. I reread the original"], ["skip", "Leave out"]], e.pick);
          const key = plan.key + "/" + e.field;
          field.input.id = "evidence-" + key;
          field.input.onchange = () => { set(key, field.read()); show(2, true); };
          row.append(field.node);
          if (e.pick === "primary") {
            const when = inputFor(key + "/checked", "Date you reread the original", e.verified);
            when.input.type = "date";
            when.input.min = e.checked;
            when.input.max = localDate();
            row.append(when.node);
          }
        }
        item.append(row);
      }
      card.append(item);
    }
    const skipped = t.pick === "skip";
    card.append(action(skipped ? "Restore topic" : "Leave out this topic", () => {
      set(pickKey, skipped ? (multiple ? "" : "0") : "skip");
      show(2, true);
    }, "text"));
    return card;
  }
  function compareTopics(plan) {
    if (plan.labels.length < 2) return;
    const labels = plan.labels.map((name, i) => session.choices[plan.key + "/label/" + i] || name);
    function update(names) {
      alignTopics(session, plan, names);
      touch();
      show(2, true);
    }
    for (const pair of plan.pairs.filter(pair => !pair.separate)) {
      const left = plan.topics[pair.i], right = plan.topics[pair.j];
      const explain = t => note(t.topic + " · " + t.options.map(o => o.name + " (" + o.location + ")").join(" / "));
      body.append(group("intake-card", h("Do these sources answer the same question?", "h4"), explain(left), explain(right),
        group("buttons", action("Compare as one topic", () => update(labels.map(name =>
          normalize(name) === normalize(right.topic) ? left.topic : name))),
        action("Keep as different topics", () => { set(plan.key + "/" + pair.field, "yes"); show(2, true); }))));
    }
    const controls = plan.labels.map((name, i) => field(name, labels[i]));
    body.append(disclosure("Align other topic names",
      note("Give two questions the same label to compare their sources. Applying labels resets topic choices for this project. Blank restores the original."),
      ...controls.map(c => c.node), action("Apply topic labels", () => update(controls.map(c => c.read())))));
  }
  function questionControls(plan) {
    const visible = plan.questions.filter(q => !q.combinedWith);
    const joined = new Map();
    for (const q of plan.questions) {
      if (!q.combinedWith) continue;
      if (!joined.has(q.combinedWith)) joined.set(q.combinedWith, []);
      joined.get(q.combinedWith).push(q);
    }
    const change = (duplicate, keep) => {
      const next = { ...session.choices, [duplicate + "/combine"]: keep };
      // Check current inputs, including a reply typed since the panel opened.
      projectPlan(plan, next);
      session.choices = next;
      touch();
      show(2, true);
      document.getElementById("reply-" + (keep || duplicate))?.focus({ preventScroll: true });
    };
    if (visible.length > 1) {
      const options = [["", "Choose a question"], ...visible.map(q => [q.field, q.text])];
      const keep = choice("Keep this wording", options);
      const duplicate = choice("Other wording for the same question",
        options.filter(([field]) => !joined.has(field)));
      const combine = action("Combine questions", () => change(duplicate.read(), keep.read()));
      const hint = note("");
      function update() {
        const selected = keep.read() && duplicate.read();
        const same = selected && keep.read() === duplicate.read();
        combine.disabled = !selected || same;
        hint.textContent = same ? "Choose two different questions." : selected
          ? "Keep “" + keep.input.selectedOptions[0].text + "” in place of “" + duplicate.input.selectedOptions[0].text + "”." : "";
      }
      keep.input.onchange = duplicate.input.onchange = update;
      update();
      body.append(disclosure("Combine duplicate questions",
        note("Keep one wording. If you already answered one, keep that one. You can separate them again."),
        keep.node, duplicate.node, hint, combine));
    }
    for (const q of visible) {
      const key = q.field;
      const f = inputFor(key, q.text, q.answer);
      f.input.id = "reply-" + key;
      f.input.oninput = () => {
        // The date marks when the wording last changed, so stray spaces keep it.
        const text = f.input.value.trim();
        if (text && text === (session.choices[key] ?? "").trim()) return set(key, f.input.value);
        if (text) session.choices[key + "/on"] = localDate();
        else delete session.choices[key + "/on"];
        set(key, f.input.value);
      };
      const reply = group("question-reply", f.node,
        check("Include this answer in the map", q.includeInSummary, value => set(key + "/summary", value ? "yes" : "no")));
      for (const other of joined.get(key) ?? []) {
        const undo = action("Separate again", () => change(other.field, ""), "text");
        undo.setAttribute("aria-label", "Separate again · " + other.text);
        reply.append(group("combined-question", note("Also asked as “" + other.text + "”"), undo));
      }
      body.append(reply);
    }
  }
  function resolveProjects() {
    const { plans } = analyzeReview(session);
    const first = plans.find(p => p.issues.length) ?? plans.find(p => p.questions.some(q => q.status === "open")) ?? plans[0];
    const plan = plans.find(p => p.key === activeKey) ?? first;
    activeKey = plan.key;
    const go = key => { activeKey = key; show(2); };
    const index = plans.indexOf(plan);
    const projects = choice("Review project", plans.map(p => [p.key,
      (p.issues.length ? "Needs a decision · " : "") + p.title + " (" + p.rows[0].assistant + ")"]), plan.key);
    projects.input.onchange = () => go(projects.read());
    body.append(group("row", h(plan.title || "Untitled project"), pill((index + 1) + " of " + plans.length)), projects.node);
    if (plan.issues.length) body.append(group("warning-box", ...plan.issues.map(t => element("p", t))));
    for (const d of plan.duplicates.filter(d => !d.separate)) {
      const other = plans.find(p => p.key === d.other);
      body.append(group("intake-card", h("Is “" + d.title + "” the same project?", "h4"),
        note("“" + d.label + "” is a project name in one and an old name in the other."),
        group("buttons", action("Same project. Join them", () => {
          for (const row of other.rows) moveProposal(session, row.index, plan.rows[0].index);
          const joined = reviewGroups(session).find(g => g.rows.some(r => r.index === plan.rows[0].index));
          session.choices[joined.key + "/identity"] = "yes";
          touch();
          activeKey = joined.key;
          show(2, true);
        }), action("Different projects", () => { set(d.field, "yes"); show(2, true); }))));
    }
    if (plan.shared.length) body.append(note("Shared names need an exact project ID · " + plan.shared.join(", ")));
    if (plan.workspaces.length > 1) {
      const where = group("intake-card", h("Which workspace is current?", "h4"));
      for (const [i, location] of [...plan.workspaces, ""].entries()) {
        const label = element("label", undefined, "tick");
        const radio = element("input");
        radio.type = "radio";
        radio.name = "workspace";
        radio.id = "workspace-" + plan.key + "/" + i;
        radio.checked = session.choices[plan.key + "/workspace"] === location;
        radio.onchange = () => { set(plan.key + "/workspace", location); show(2, true); };
        const origins = plan.rows.filter(r => r.workspace === location).map(r => r.assistant);
        label.append(radio, element("span", location ? location + " · " + origins.join(", ") : "Leave the workspace out"));
        where.append(label);
      }
      body.append(where);
    }
    compareTopics(plan);
    const topics = plan.topics.filter(t => !t.custom);
    const disputed = t => t.options.length > 1 || t.options.some(o => o.evidence.some(e => e.conflict));
    for (const t of topics.filter(disputed)) body.append(topicCard(plan, t));
    const added = disclosure("Add or replace a source",
      note("If a proposed original is wrong, leave out that topic above. Enter the right source here."),
      inputFor(plan.key + "/new/topic", "Topic", plan.additions[0]).node,
      inputFor(plan.key + "/new/source", "Source name", plan.additions[1]).node,
      inputFor(plan.key + "/new/location", "Where to check", plan.additions[2]).node);
    added.open = !plan.topics.length || plan.additions.some(Boolean) || plan.topics.every(t => !t.selected && t.pick === "skip");
    body.append(added);
    if (plan.questions.length) {
      body.append(h("Questions for you", "h4"), note("Answers are saved as dated owner decisions beside the summary. Leave an answer blank to keep the question open."));
      questionControls(plan);
    }
    const extra = field("Additional questions, one per line", plan.additionalQuestions, "", "lines");
    body.append(disclosure("Add or edit questions", extra.node, action("Apply questions", () => {
      setExtraQuestions(plan, session.choices, extra.read().join("\n"));
      touch();
      show(2, true);
    })));
    body.append(h("Project details", "h4"), element("p", plan.summary), ...editPlan(plan));
    for (const t of topics.filter(t => !disputed(t))) body.append(topicCard(plan, t));
    body.append(action("Set this project aside", () => {
      if (!confirm("Leave these proposals out of the map? You can restore them in Match.")) return;
      for (const row of plan.rows) moveProposal(session, row.index, "omit");
      touch();
      activeKey = "";
      show(plans.length === 1 ? 1 : 2);
    }, "text"));
    bar.append(action("Groups", () => show(1)));
    if (index + 1 < plans.length) bar.append(action("Next project", () => go(plans[index + 1].key)));
    bar.append(action("Review all →", () => show(3), "primary"));
  }
  function finish() {
    const { plans, blocked, rules, excluded } = analyzeReview(session);
    const unanswered = plans.flatMap(p => p.questions).filter(q => q.status === "open").length;
    body.append(h(blocked ? plural(blocked, "project") + (blocked === 1 ? " still needs a decision" : " still need decisions") : "Review your map"),
      note(plural(plans.length, "project") + " · " + plural(unanswered, "open question") + " · " + plural(excluded, "proposal") + " left out"),
      disclosure("History coverage and gaps", coverage()));
    const ordered = [...plans].sort((a, b) => Number(Boolean(b.issues.length)) - Number(Boolean(a.issues.length)));
    const list = group("final-list");
    function rowForProject(p) {
      const edit = action(p.issues.length ? "Resolve" : "Edit", () => { activeKey = p.key; show(2); });
      const block = group("final-project", groupHeader(p.title || "Untitled project", edit), element("p", p.summary));
      for (const issue of p.issues) block.append(element("p", issue, "gap"));
      for (const t of p.topics.filter(t => t.selected)) {
        block.append(note(t.topic + " → " + t.selected.name + " · " + t.selected.location +
          (t.selected.lastVerified ? " · Last verified " + t.selected.lastVerified : "")));
        for (const c of t.copies) block.append(note("Copy only · " + c.name + " · " + c.location));
      }
      for (const q of p.questions.filter(q => !q.combinedWith)) block.append(note(q.text + " · " + (q.answer || "Open") +
        (q.answer && !q.includeInSummary ? " · Kept in review only" : "")));
      const facts = p.topics.flatMap(t => t.selected?.evidence ?? []).filter(e => e.pick === "provisional" || e.pick === "primary");
      const kept = [...p.limits, ...facts.map(r => (r.pick === "primary" ? "Primary, reread " + r.verified : "Provisional") +
        " · " + r.claim + " · " + r.reference)];
      block.append(disclosure("Limits and evidence", ...kept.map(note)));
      if (p.workspace) block.append(note("Workspace · " + p.workspace));
      if (p.aliases.length) block.append(note("Also called " + p.aliases.join(", ")));
      return block;
    }
    if (plans.length > 5) {
      const search = field("Find a project", "", "Name, alias or ID", "search");
      const view = choice("Show projects", [["all", "All projects"], ["issues", "Needs a decision"],
        ["unanswered", "Unanswered questions"]], blocked ? "issues" : "all");
      const summary = note("");
      body.append(group("pair", search.node, view.node), summary);
      function filterPlans() {
        const term = normalize(search.read());
        const visible = ordered.filter(p => {
          if (view.read() === "issues" && !p.issues.length) return false;
          if (view.read() === "unanswered" && !p.questions.some(q => q.status === "open")) return false;
          return [p.title, ...p.aliases, ...p.externalIds].some(name => normalize(name).includes(term));
        });
        summary.textContent = "Showing " + visible.length + " of " + plans.length + ". Approval applies to all included projects.";
        list.replaceChildren(...visible.map(rowForProject));
      }
      search.input.oninput = view.input.onchange = filterPlans;
      filterPlans();
    } else list.append(...ordered.map(rowForProject));
    body.append(list);
    if (rules.length) {
      body.append(h("Proposed shared rules", "h4"), note("Only selected rules will appear in every project brief."));
      rules.forEach((r, i) => {
        const origins = session.drafts.filter(d => d.rules?.some(rule => normalize(rule) === normalize(r)));
        body.append(group("proposed-rule", check(r, session.choices["rule/" + i] === "yes",
          value => set("rule/" + i, value ? "yes" : "no")), note(origins.map(d => d.assistant).join(" · "))));
      });
    }
    body.append(note("Save review keeps your drafts and choices together. The map includes only selected records. Imported evidence stays provisional until you verify it against the original."));
    let approved = false;
    if (!blocked) body.append(check("I reviewed the matches, sources and gaps and approve this new map.", false, value => { approved = value; }));
    bar.append(action("Back", () => show(2)));
    if (blocked) return;
    bar.append(action(demo() ? "Open practice map" : "Approve & save JSON", () => {
      if (!approved) throw new Error("Confirm your review before opening the map.");
      const next = approveReview(session, approved);
      if (!data.example && data.projects.length && !confirm("Open a new map in this tab? Save any work you need first. No existing file will be changed.")) return;
      if (!next.example) download("registry.json", JSON.stringify(next, null, 2) + "\n", "application/json");
      dialog.close();
      data = next;
      dirty = false;
      selected = next.projects[0].id;
      filter.value = "";
      pending = false;
      session = null;
      phase = 0;
      activeKey = "";
      refresh();
      notify(next.example ? "Practice map opened. All records are fictional." : "Your map is ready. Check your downloads for registry.json. Use Edit project to verify provisional evidence.");
      window.scrollTo(0, 0);
    }, "primary"));
  }
  start.onclick = () => show(phase);
  byId("history-close").onclick = () => dialog.close();
  dialog.onclose = () => { if (session) notify("Review paused in this tab. Choose Build from history to continue or save your review."); };
  window.addEventListener("beforeunload", event => {
    if (pending && session && !demo()) { event.preventDefault(); event.returnValue = true; }
  });
  if (session) show(1);
}
