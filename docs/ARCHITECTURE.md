# Architecture

```
Page DOM → content script (adapters, observer, Shadow-DOM UI)
        → service worker (cache in IndexedDB, priority queue, matching engine)
        → Native Messaging port (chrome.runtime.connectNative)
        → Node native host (stdin/stdout, length-prefixed JSON, bounded queue)
        → spawn(claude | codex) with argv array, prompt on stdin, tools disabled / read-only
        → zod-validated JSON → back up the chain
```

Contracts (single source of truth): `src/shared/schemas.ts` (job, profile, analysis, result),
`src/shared/protocol.ts` (native protocol), `src/shared/messages.ts` (content/options ↔ service worker).

Key decisions
- **Score is deterministic.** AI returns per-requirement assessments + responsibility alignment only
  (`MatchAnalysis`); `src/shared/matching.ts` computes the weighted score. Unknown ≠ gap: unknown
  categories are dropped and weights renormalised; confidence falls. Hard-constraint violations cap
  the score (label `blocked`) and are always listed.
- **Normalize once per job content, match per profile.** Caches: `jobs[jobId|contentHash|schema]`,
  `matches[jobId|contentHash|profileVersion|configVersion|schema|weightsHash]`.
- **Deterministic first.** JSON-LD / DOM fields win over AI for the fields they provide
  (`fieldOrigin`). Listing cards alone yield a `preliminary` status, never a score.
- **Host safety.** Fixed set of providers; executable paths come from host config/env (never from
  the extension); `spawn` without shell; job text only on stdin, wrapped as untrusted data;
  no tools (claude `--tools ""`) / read-only sandbox (codex); output must validate against zod.
- **Fixed extension ID** via `key` in manifest so the native host manifest `allowed_origins` is stable.
