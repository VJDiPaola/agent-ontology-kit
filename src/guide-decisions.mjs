// The harness translates ordinary replies into the same decisions as the UI.
// Only expose choices for the current group membership and source options.
import { array, fields, line, localDate, normalize } from "./registry.mjs";
import { alignTopics, analyzeReview, candidates, moveProposal, reviewGroups, setExtraQuestions, validateReview } from "./intake.mjs";

const today = () => localDate();
const insist = (ok, message) => { if (!ok) throw new Error(message); };
const original = row => ({
  proposal: row.index, assistant: row.assistant, name: row.name, reference: row.reference,
  summary: row.summary, workspace: row.workspace, aliases: row.aliases, externalIds: row.externalIds
});

function describeGroup(plan) {
  const key = name => plan.key + "/" + name;
  const choices = {};
  const option = (field, values) => { choices[key(field)] = values; return key(field); };
  const text = field => option(field, "text");
  const list = field => option(field, "lines");
  const changes = {
    name: text("name"), summary: text("summary"), workspace: text("workspace"),
    aliases: list("aliases"), externalIds: list("ids"), limits: list("limits"), additionalQuestions: list("new/questions"),
    additionalSource: { topic: text("new/topic"), name: text("new/source"), location: text("new/location") }
  };
  if (plan.rows.length > 1) changes.confirmSameProject = option("identity", ["yes"]);
  const questions = plan.questions.map((q, i) => ({
    ...q, field: text("answer/" + i),
    summaryField: option("answer/" + i + "/summary", ["yes", "no"]),
    ...(plan.questions.length > 1 && !q.answer ? { combineWithField: text("answer/" + i + "/combine") } : {})
  }));
  const similarTopics = plan.pairs.map(pair => ({
    topics: [plan.topics[pair.i].topic, plan.topics[pair.j].topic],
    distinct: pair.separate, keepSeparate: option(pair.field, ["yes", "no"])
  }));
  const possibleDuplicates = plan.duplicates.map(d => {
    choices[d.field] = ["yes", "no"];
    return { group: d.other, name: d.title, sharedName: d.label, distinct: d.separate, keepSeparate: d.field };
  });
  const topics = plan.topics.map(t => ({
    topic: t.topic, selected: t.pick || null, selectedCopies: t.copies,
    field: t.custom ? undefined : option(t.field, [...t.options.map((_, i) => String(i)), "skip"]),
    options: t.options.map((o, i) => ({
      value: String(i), name: o.name, location: o.location, reportedBy: o.origins,
      lastVerified: o.lastVerified || null, verifiedOnField: t.custom ? undefined : text(t.field + "/" + i + "/verified"),
      copies: o.copies, includeCopies: o.includeCopies,
      copiesField: o.copies.length ? option(t.field + "/" + i + "/copies", ["yes", "no"]) : undefined,
      ...(t.options.length > 1 ? {
        copyOf: o.copyOf, copyOfField: option(t.field + "/" + i + "/copy-of",
          ["", ...t.options.flatMap((_, j) => j === i ? [] : [String(j)])])
      } : {}),
      observations: o.evidence.map(e => ({ ...e, field: option(e.field, ["provisional", "primary", "skip"]),
        rereadOn: text(e.field + "/checked") }))
    }))
  }));
  return {
    group: {
      group: plan.key, name: plan.title, issues: plan.issues, proposals: plan.rows.map(original),
      sharedNames: plan.shared, possibleDuplicates, summary: plan.summary, aliases: plan.aliases, externalIds: plan.externalIds,
      limits: plan.limits, workspace: plan.workspace, workspaceOptions: plan.workspaces,
      questions, additionalQuestions: plan.additionalQuestions, topics, topicLabels: plan.labels, similarTopics, changes
    },
    choices
  };
}

export function guideReview(session) {
  const { plans, rules, blocked, excluded } = analyzeReview(session);
  const allowed = new Map();
  const groups = plans.map(plan => {
    const { group, choices } = describeGroup(plan);
    for (const [field, values] of Object.entries(choices)) allowed.set(field, values);
    return group;
  });
  const proposedRules = rules.map((text, i) => {
    const field = "rule/" + i;
    allowed.set(field, ["yes", "no"]);
    return { text, field, included: session.choices[field] === "yes" };
  });
  const excludedProposals = candidates(session.drafts).flatMap((row, i) =>
    session.assignment[i] === -1 ? [original({ ...row, index: i })] : []);
  const coverage = session.drafts.map(({ assistant, reviewed, gaps }) => ({
    assistant, reviewed, gaps, replacedBy: session.replacements?.find(link => link.from === assistant)?.to
  }));
  return { groups, allowed, proposedRules, blocked, excluded, excludedProposals, coverage };
}

function validateChoice(value, spec, field) {
  insist(spec, "Unknown or outdated field " + field + ". Read the current review again.");
  insist(typeof value === "string", field + " requires a string value.");
  const checkReserved = /\/(?:name|aliases|ids)$/.test(field);
  if (Array.isArray(spec)) {
    insist(spec.includes(value), field + " accepts " + spec.join(", ") + ".");
  } else if (spec === "lines") {
    for (const part of value.split(/\r?\n/).filter(Boolean)) {
      line(part, field);
      if (checkReserved) insist(!/^(project|source):/.test(normalize(part)), field + " uses a reserved prefix.");
    }
  } else if (value) {
    line(value, field);
    if (checkReserved) insist(!/^(project|source):/.test(normalize(value)), field + " uses a reserved prefix.");
  }
}

export function applyAnswer(current, revision, packet) {
  fields(packet, "Answer", ["revision"], ["set", "moves", "align"]);
  insist(packet.revision === revision, "This review changed. Read the current review before applying answers.");
  const operations = ["set", "moves", "align"].filter(k => Object.hasOwn(packet, k));
  insist(operations.length === 1, "Supply exactly one of set, moves or align.");
  const next = structuredClone(current);
  if (operations[0] === "moves") {
    array(packet.moves, "moves", 1);
    for (const move of packet.moves) {
      fields(move, "Move", ["proposal", "to"]);
      insist(move.to !== move.proposal, "A proposal cannot join itself.");
      moveProposal(next, move.proposal, move.to);
    }
  } else if (operations[0] === "align") {
    fields(packet.align, "Topic alignment", ["group", "labels"]);
    const plan = analyzeReview(next).plans.find(p => p.key === packet.align.group);
    insist(plan, "Unknown group. Read the current review.");
    array(packet.align.labels, "labels", 1);
    for (const label of packet.align.labels) line(label, "Topic label");
    alignTopics(next, plan, packet.align.labels);
  } else {
    const updates = packet.set;
    insist(updates && typeof updates === "object" && !Array.isArray(updates) && Object.keys(updates).length,
      "Supply answers keyed by review field.");
    const { allowed } = guideReview(next);
    for (const [field, value] of Object.entries(updates)) {
      validateChoice(value, allowed.get(field), field);
      if (field.endsWith("/new/questions")) continue;
      const unchanged = typeof value === "string" && value.trim() === (next.choices[field] ?? "").trim();
      next.choices[field] = value;
      // Record the day an answer was given. Reopening a question clears it.
      if (/\/answer\/\d+$/.test(field) && !unchanged) {
        if (value.trim()) next.choices[field + "/on"] = today();
        else delete next.choices[field + "/on"];
      }
    }
    // Resolve indices against the submitted revision before changing the question list.
    for (const group of reviewGroups(next)) {
      const field = group.key + "/new/questions";
      if (Object.hasOwn(updates, field)) setExtraQuestions(group, next.choices, updates[field]);
    }
    for (const [field, value] of Object.entries(updates)) {
      if (!field.endsWith("/copy-of") || !value) continue;
      const topic = field.split("/").slice(0, -2).join("/");
      insist(next.choices[topic] === value, "A copy must point to the selected original for this topic.");
    }
  }
  validateReview(next);
  analyzeReview(next);
  return next;
}
