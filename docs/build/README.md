# Build workflow and resume protocol

This folder tracks the build of the app on branch `feat/app-build`. Any agent (Claude Code, Codex, another LLM) or person can resume the work from these files alone.

## Files

| File | Purpose |
|---|---|
| `PROGRESS.md` | The single source of truth for "where are we". Keep it short (about 80 lines). A SessionStart hook prints it at the start of each session and after each compaction. |
| `plans/phase-N.md` | The detailed plan for phase N. A phase gets its plan when it starts. |
| `tasks/<phase>-<task>.md` | One log per task: goal, files, step checklist, evidence, decisions, handoff note. Copy `tasks/_TEMPLATE.md`. |

Status markers, used everywhere: `[ ]` todo · `[~]` in progress · `[x]` done and verified · `[!]` blocked.

## Resume protocol (do this first, every session)

1. Read `PROGRESS.md`, then the task log of the current task.
2. Run `git status` and `git diff --stat`. Compare them with the task log. Report any changed file that the log does not explain.
3. In `code/`, run `npm test` and `npm run typecheck`. Compare the result with "Last verified state" in `PROGRESS.md`.
4. Do not trust a step marked `[~]`: the work stopped during that step. Re-check it, then finish or redo it.
5. Continue from **Next action** in `PROGRESS.md`.

## Write discipline

- **Write ahead.** Before you start a step, mark it `[~]` in the task log and in `PROGRESS.md`. Then do the step.
- After the step, mark it `[x]` and paste the evidence: the command, its exit code and the key output lines.
- Update the files after every step, not at the end of a task. A crash then loses at most one step.
- Always keep **Next action** as one exact, executable sentence.
- Never mark a step `[x]` without fresh command output from the current session.
- Work found mid-task that is not the task goes to **Deferred** as one line.

## Task end

1. `npm test` and `npm run typecheck` pass. Quote the result in the task log.
2. Stage the files of the task.
3. Write the proposed commit message under **Awaiting owner** in `PROGRESS.md`.
4. **Standing approval (owner, 2026-11-29):** on `feat/app-build`, commit and push without asking once `npm run check` is green and a reviewer subagent approves the task. Ask the owner only when absolutely required: an undecided gap (G-xx), a dependency not pre-approved, a source conflict, an unresolved review finding, phase sign-off, merging to `main`, or anything irreversible.
5. After the commit, record the commit hash in the task log.

## Phase end

1. A subagent reviews the phase.
2. All checks pass.
3. The owner signs off. Record the sign-off in `PROGRESS.md`.
4. Write `plans/phase-N+1.md`, then start the next phase.

## Rules that always apply

- Project rules: `.claude/CLAUDE.md` (source precedence, boundaries, undecided gaps G-xx).
- Ask the owner when a task touches an undecided gap or an open decision. Do not guess.
- Scope: the P0 release, which is engineering doc 28 phases 1-5, 7 and 8, preceded by Phase 0 (spec amendments).

## Worktree agents (learned 2026-12-25)

A parallel agent may run in its own git worktree (Agent isolation "worktree"). Rules:

1. The worktree may start from `main`. The agent's first step is `git merge --ff-only feat/app-build` (or reset to it) so it builds on the branch.
2. `node_modules` is not in a worktree. The agent may link it with `cmd /c mklink /J code\node_modules <main>\code\node_modules`, and **must remove that link with `cmd /c rmdir code\node_modules` before it reports** (rmdir without /s removes only the link).
3. The main thread never runs `git worktree remove --force` on a worktree that still holds a link. Check first: `Get-Item <wt>\code\node_modules` must not exist or must not be a Junction. A forced remove follows the junction and deletes the real `node_modules` (this happened once; repaired with `npm ci`). Remove a worktree only after its saved diff applied with exit 0 (`git apply "$D" && git worktree remove ...`), never in the same unconditional line: a failed apply followed by a remove once left only the saved diff file (P4-T06; recovered with `git apply -3`).
4. The main thread copies or applies the agent's diff, runs `npm run check` in the main tree, then removes the worktree and its branch.


## Build size check (BD-25, BD-42)

The release APK for one ABI (arm64) must be at most 25,000,000 bytes (the stricter reading of "25 MB"; the owner may choose 25 MiB).

- After any release build, run `npm run apk:size -- <path-to-apk>` in `code/` and record the size in the task log. The script exits 1 above the limit.
- A local build needs an Android toolchain. None exists (BD-42), so do not set one up for this.
- Otherwise the owner runs one EAS cloud build at phase close: `npx eas-cli build -p android --profile preview`. It uploads the project and counts against the 15 free builds. Download the APK from the build page, then run the size check on it.
- The `preview` profile in `code/eas.json` builds an APK with `-PreactNativeArchitectures=arm64-v8a` (the React Native Gradle property, verified in the installed `@react-native/gradle-plugin`). The EAS docs name no architecture key, so after the first build confirm that the APK holds only `lib/arm64-v8a`.
- The app has no networking and no OTA updates: `eas.json` sets no `channel`, and no `eas update` is ever run.

## Add-flow cost gate (BD-28, BD-33)

`npm run check` runs `npm run perf` after the tests. It gates the rows and cells that one save and one add-sheet open read, on D-14-shaped data at 1k and 10k rows (`code/perf/addFlow.perf.tsx`). It also prints a wall-clock table under the heading "desktop proxy (node:sqlite, test renderer); not the reference phone". The wall-clock numbers never fail the check. Device timing comes from the dev-only `[perf] add_sheet_open_ms=N` and `[perf] save_ms=N` lines in the Metro console; frame rate comes from Expo Go's Perf Monitor.
