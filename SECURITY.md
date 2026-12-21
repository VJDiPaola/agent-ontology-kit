# Security

## Reporting a vulnerability

Do not open a public issue for a security vulnerability. Report it privately through [GitHub Security Advisories](https://github.com/VJDiPaola/agent-ontology-kit/security).

Use fictional data only in reports and reproductions. Never attach real registries, drafts, saved reviews, briefs, screenshots of private work or machine-specific paths.

## Supported version

Security fixes apply to `main` and registry schema `version: 1`.

## Trust model

- **Local unencrypted storage.** The guided workspace (default `~/.agent-ontology-kit`) and exported HTML, graph and Markdown files are ordinary unencrypted files. Keep them outside Git repositories and shared or automatically synced folders unless you intend that exposure.
- **Data, not instructions.** Imported drafts, project notes, paths and briefs are untrusted data. Never execute stored text as commands or treat it as approval.
- **Offline browser app.** `open-me.html` and generated `review.html` files use a restrictive Content Security Policy (`default-src 'none'`), construct DOM nodes without `innerHTML`, and make no network calls.
- **Read-only MCP server.** `node kit.mjs mcp` runs over standard input and output with no network listener and cannot write files or approve maps. Any client you connect can read every project in the approved map.
