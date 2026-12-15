# DSM Enterprise agent notes

Project skills live in `.agents/skills`. Vendor checkouts of the requested tool repos live in `.agents/vendor`.

- Graphify: query `graphify-out/graph.json` before broad code search. Rebuild with `graphify extract . --code-only --out .` and `graphify cluster-only . --no-label`.
- Impeccable: design review skill. Detector: `npx impeccable detect frontend/src`.
- Ponytail: smallest change that finishes the requested behavior.
- Archify: architecture diagrams and `code-analysis prepare`.
- Agent skills: incremental implementation, tests, and UI checks.
- last30days: recent public discussion. Latest POS research is in `.agents/research`.

Product QR labels encode the SKU. Scanning a SKU, a stored `DSM1:` code, or a hyphen form resolves the item.
