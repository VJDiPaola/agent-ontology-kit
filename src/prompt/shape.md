Follow this fictional shape. Replace every example value. Set example to false for my data. Use a distinct assistant name. The reviewed and gaps lists must say what you inspected, what you could not inspect and any meaningful limits on completeness. Include dates, counts and resume points when known. Do not invent counts.

```json
{
  "format": "ontology-draft-v1",
  "assistant": "Example assistant · batch 1",
  "example": true,
  "reviewed": ["Project notes and accessible session index, April 2026"],
  "gaps": ["Earlier conversations are unavailable."],
  "rules": ["Ask before sending a message."],
  "projects": [
    {
      "name": "Garden Club",
      "summary": "Neighbors organize a seed exchange.",
      "reference": "Planning session, April 2",
      "aliases": ["Seed Swap"],
      "externalIds": ["events/24"],
      "workspace": "Club planning folder",
      "sources": [
        {
          "topic": "Event date",
          "name": "Club calendar",
          "location": "Events / Spring",
          "reference": "Committee note naming the calendar, April 2",
          "copies": [{"name": "Flyer", "location": "Print folder / April"}],
          "evidence": [
            {
              "level": "draft",
              "claim": "A spring schedule was drafted.",
              "reference": "Spring tab, revision 3",
              "occurred": "2026-04-02",
              "checked": "2026-04-03"
            }
          ]
        }
      ],
      "limits": ["Do not announce a date without confirmation."],
      "questions": ["Has the spring date been confirmed?"],
      "related": []
    }
  ]
}
```

The top-level fields format, assistant, example, reviewed, gaps and projects are required. Each project needs name, summary and reference. Other project fields are optional. A source requires topic, name and location. Include its own optional reference when you know which record establishes its authority. A project reference only supports identity. Each copy requires name and location. Each evidence item needs all five fields shown. Related entries must name another project in this same draft. Use single-line, nonempty strings, unique keys, no extra fields and YYYY-MM-DD dates. Use empty arrays or omit optional fields when you lack evidence.
