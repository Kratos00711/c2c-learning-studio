# Structured lab cases — work in progress

This development note is superseded by `docs/checkpoints/CHECKPOINT_v6_6.md`. Authors can define structured inputs and expected outputs when publishing a lab. The execution service remains disabled; cases are stored as data only and are not evaluated.

- Each published lab may have up to 20 ordered cases, with a label, input, expected output and sample/private visibility. Sample cases may be shown to enrolled students. Private cases must never be returned by learner commands or granted through learner RLS policies.
- Case publication must commit atomically with the immutable lab and starter. The existing author lifecycle locks and course assignment checks remain in force. Existing labs, drafts, submissions and catalog commands stay compatible.
- Bound each input/output to 4,096 UTF-8 bytes and the combined case input/output to 32,768 bytes. Enforce field types and exact keys at both gateway and database boundaries, and use fixed parameterized commands. Author inspection requires MFA and assigned-course authorization. Student reads require a current eligible enrollment and active organisation.
- Test locally in a fresh Docker cluster, including tenant/role isolation, private-case denial, boundaries and revocation races. Then apply only to the pinned synthetic development project and run dedicated browser and hosted regressions with guarded cleanup.

See `docs/checkpoints/CHECKPOINT_v6_6.md` for completed Docker, synthetic browser, hosted regression and cleanup evidence. No code execution was enabled.
