# P1-SR: senior-engineer review of the Phase 1 build (fable)

- **Status:** [x]
- **Requested by:** owner, 2026-12-25 ("before going to expo do a review of a senior engineer who is expert in the stack, use fable model")
- **Reviewer:** fable model, expert in RN 0.88 / Expo SDK 58 / expo-sqlite / TS / Jest / node:sqlite; read-only; verified API facts against installed packages
- **Verdict:** READY FOR DEVICE TEST. Doc 28 Phase 1 "Done when" met. Ran `npm run check` (528 passed) and expo-doctor (20/20) itself.

## Findings

1. HIGH validation context loaded outside the write slot → Phase 2 first task.
2. HIGH writer and balance scan all rows of touched accounts twice per save → Phase 2 first task (save budget at 10k-100k).
3. MEDIUM WritePlan covers inserts only → Phase 2 first task (updated/deleted by ID).
4. MEDIUM no device-path proof → covered by the owner's device smoke test (check WAL, kill-and-reopen).
5. LOW connection not closed on App unmount → fixed (DeviceServices.close(); App closes on unmount and a late-opening handle).
6. LOW scan gaps → fixed (bare Node built-ins via builtinModules; new B-FIXTURES; B-DOMAIN rejects react-native-* and @react-native/*).
7. LOW transaction kind cast unchecked → fixed (RowDecodeError).
8. (from fix worker) startup checks matched only the flag message, so a bad kind would throw → fixed: shared RowDecodeError, startupChecks catches by type (test failed first: 1 failed, 17 passed → pass).

## Evidence

- Fix worker: scan RED 10 rows → 25/25; App close RED 3 → GREEN; kind decode RED → GREEN.
- Main thread: `npx jest startupChecks src/data/repositories` 47 passed; `npm run check` exit 0, 543 passed.

## Owner decisions made during this step

BD-25 APK ≤ 25 MB (arm64); BD-26 reference phone 3-4 GB RAM, Android 10+; BD-27 60 fps for all motion; BD-28 speed gates from Phase 2. Doc 21 §2a amended.
