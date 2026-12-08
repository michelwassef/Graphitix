# Prism batch reporting

Maintain only [the canonical execution ledger](../../../docs/development/prism-import-compatibility-progress.md).

Before a batch: record the current source baseline, one bounded objective, affected owners and exact acceptance checks. Preserve unrelated dirty changes.

After a batch: record changed files, concrete behavior gained, commands/results, source/oracle fingerprints, read/render/reopen/native evidence, failures and exact next action. A structural self-roundtrip is not native certification. Keep native numeric oracles outside application state.

Do not copy the roadmap or older checkpoint ledgers into the dashboard. Use targeted checks, compact JSON receipts and existing runners; do not repeatedly scan all history or export full source ZIPs during local development.
