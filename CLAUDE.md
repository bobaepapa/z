# Zera

Only AI agents write and edit Zera programs. The main design goal is context with minimal parsing: one small query shows a part, what it uses and what uses it.

Apply this to every change to the language, compiler or CLI:

- Every new part has an ID that `get` and `edit` accept.
- Every new reference appears in `uses` and `usedBy` of `zera context` (`context.mts`), with a test.
- If an edit needs information that `context` does not show, improve the query before relying on reading the whole file.

The full rules and current gaps are in the Context section of `docs/design.md`.

Before editing a `.zr` file, run `./zera context file id` on the part, then change it with `set` or `edit`.

Test with `node --test test.mjs analyze.test.mjs zera.test.mjs`.
