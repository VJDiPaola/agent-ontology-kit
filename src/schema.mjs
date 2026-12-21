// The published JSON Schema for a registry. It describes shape only. The kit's
// own validator also checks references, uniqueness and date order.
import { levels, version } from "./registry.mjs";

const lineRef = { $ref: "#/$defs/line" };
const dateRef = { $ref: "#/$defs/date" };
const idRef = type => ({ $ref: "#/$defs/" + type + "Id" });
const list = (items, minItems = 0) => ({ type: "array", items, uniqueItems: true, ...(minItems ? { minItems } : {}) });
const idDef = type => ({ type: "string", maxLength: 100, pattern: "^" + type + ":[a-z0-9]+(-[a-z0-9]+)*$" });
const record = (properties, optional = []) => ({ type: "object", additionalProperties: false,
  required: Object.keys(properties).filter(k => !optional.includes(k)), properties });

export function registrySchema() {
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: "https://raw.githubusercontent.com/VJDiPaola/agent-ontology-kit/main/docs/registry.schema.json",
    title: "Agent Ontology Kit registry",
    $defs: {
      line: { type: "string", minLength: 1,
        pattern: "^(?!.*[\\u0000-\\u001f\\u007f-\\u009f\\u2028\\u2029\\u202a-\\u202e\\u2066-\\u2069])\\S(.*\\S)?$" },
      date: { type: "string", format: "date", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
      projectId: idDef("project"),
      sourceId: idDef("source")
    },
    ...record({
      version: { const: version },
      example: { type: "boolean" },
      rules: list(lineRef),
      projects: { type: "array", items: record({
        id: idRef("project"), name: lineRef, aliases: list(lineRef), externalIds: list(lineRef), summary: lineRef, workspace: lineRef,
        decisions: { type: "array", items: record({ question: lineRef, answer: lineRef, decided: dateRef }, ["decided"]) },
        topics: { type: "array", minItems: 1, items: record({ topic: lineRef, source: idRef("source"), lastVerified: dateRef }, ["lastVerified"]) },
        receipts: { type: "array", items: record({
          level: { enum: Object.keys(levels) }, confidence: { enum: ["primary", "provisional", "superseded"] },
          claim: lineRef, source: idRef("source"), reference: lineRef, occurred: dateRef, checked: dateRef }) },
        limits: list(lineRef, 1), questions: list(lineRef), related: list(idRef("project"))
      }, ["workspace", "decisions"]) },
      sources: { type: "array", items: record({ id: idRef("source"), name: lineRef, location: lineRef, mirrorOf: idRef("source") }, ["mirrorOf"]) }
    })
  };
}
