# Features

| File                                               | Covers                                                          |
| -------------------------------------------------- | --------------------------------------------------------------- |
| [draft.md](draft.md)                               | Photo to draft, price repair, comparisons, editing, copying, restoring |
| [failures-and-limits.md](failures-and-limits.md)   | Provider errors, cancelling, the allowance, refused API input   |
| [photos-and-layout.md](photos-and-layout.md)       | Adding and removing photos, the phone layout, the other pages   |

Before any file: Launch, Helpers and Doctor from [SKILL.md](../SKILL.md) in this shell. Each file starts with `fresh_studio`, so they run in any order.

A step passes when it prints only `ok` lines. The brand picks the stand-in's answer: `FAIL` always fails, `ONCE` fails on the first of the two tries, `SLOW` takes five seconds. Every answer has a suggested price of $99 in a reversed range of $25 to $15, which the app has to repair.
