# pixel-village — Agent Guidelines

## Governance Baseline (Lightweight — 2.0.0-rc.12)

- **Source Baseline**: `agent-development-governance` `2.0.0-rc.12` (`83844d16a6`)
- **Repository Quality (`REPOSITORY_QUALITY_V1`)**:
  - Keep public and private boundaries explicit; never commit local absolute paths, private inventories, credentials, or raw machine logs to public remotes.
  - Keep documentation aligned with actual reader tasks and verified entrypoints.
  - Preserve local adoption boundaries and rollback/recovery safety; do not silently rewrite unrelated files.
- **Workbench Portal Registration**: Keep `workbench.manifest.json` and portal registry responsibilities in sync (`portal/workbench.py find` before creating new entrypoints).
- **Upgrade Path**: When this repository adopts multi-agent Spec/ExecPlan workflows, upgrade from lightweight governance to full vendored `.agents/` via `agent-development-governance/tools/vendor.py`.
