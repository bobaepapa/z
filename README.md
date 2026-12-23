# Zera

**A programming language designed for AI agents to understand instantly.**
(AI 에이전트가 맥락을 즉시 파악하도록 설계한 프로그래밍 언어)

[![Linux](https://github.com/bobaepapa/zera/actions/workflows/linux.yml/badge.svg)](https://github.com/bobaepapa/zera/actions/workflows/linux.yml) · Alpha · [MIT](LICENSE)

A Zera program is a typed graph stored as JSON. An agent looks up any part by ID together with the definitions it uses, changes it, and gets the edit checked before the file is saved. The same program compiles to a native binary.

## Background

In 2016, AlphaGo beat Lee Sedol, one of the greatest Go players in the world. It had learned from human games, and people could still study and debate its moves. In 2017 came AlphaGo Zero, trained only by playing against itself, with no human games at all. It beat the version that had defeated Lee **100 to 0**. Its play was far beyond human strength, and its moves were often hard for people to explain.

Programming languages today are like the first AlphaGo: built on human experience. They evolved to be convenient for people and to prevent human mistakes. Zera started from the expectation that a different kind of language is coming: **one made only for AI agents.**

## Why Zera

Existing languages evolved for people. Portability, protection from human mistakes and reuse save human effort, often at some cost in productivity or performance. Agents have a different strength: they take in context far faster than people, as long as it reaches them directly. **Zera is designed to deliver that context instantly.**

| When people write code | When agents write code |
|---|---|
| Context is learned once and remembered | Context is rebuilt in every new session |
| Typing and remembering syntax is expensive | Reading and writing tokens is expensive |
| One portable implementation saves effort | Generating one per target may be cheap |
| Errors are explained in prose | Errors should name the exact node to fix |

Existing languages store a program as text files laid out for human readers. That can cost an agent at every step of a change:

- **Building context.** One function rarely explains itself. To change it safely, an agent follows imports to types, helpers and configuration, then looks for callers, often opening many files to use a few lines from each. The links between them are names in text, so the agent has to work out what each name refers to. Much of this is repeated in a new session, and everything read takes up limited context.
- **Finding the exact spot.** Search returns matching text, not meaning. The same name can appear in comments, tests and unrelated code, and the agent reads around each match to rule it out.
- **Making the edit.** Common edit tools match exact text or line numbers. A small change means repeating nearby code, and the edit can fail if the text has shifted or appears twice.
- **Checking the result.** The edit is usually saved first and checked later by a separate compiler or test run. One mistake can produce many errors, and each retry adds more output to read.

Language servers and structured edit tools reduce some of these costs, but the source is still text. Zera makes the typed graph itself the source: every part has an ID, an agent can read one node at a time, and a rejected edit never reaches the file. One command returns a node, the definitions it uses and the IDs that use it, so the agent does not have to open files and trace names to learn what a change affects.

Zera tests whether a language designed for the right-hand column is actually better. **That is still an open question**, and the roadmap is built to answer it early.

## Goals

**The main goal is instant context.** From one small query, an agent should learn what a part does, when it runs, what it uses and what a change affects, without parsing the rest of the program. The other goals follow from this one, and every later stage has to keep it true.

The first adoption goal is to replace existing languages with Zera in two areas: **systems programming** and **backend development**.

| Goal | How we measure it |
|---|---|
| **Instant context** | Tokens and lookups needed before the first correct edit, including documentation |
| Cheaper edits | Tokens, retries and time to finish one verified change |
| Cheaper fixes | Whether an error gives the location and, where possible, a failing input |
| Fast programs | Run time and peak memory on the real target |
| Same behavior everywhere | One set of checks, run on every target |

The aim is practical: replace existing languages early, one real workload at a time. Zera starts with a single workload, compares it with an existing language, and expands only when the results justify it. The [roadmap](#roadmap) breaks this into milestones, each with a condition for moving on.

## What works today

| Part | Status |
|---|---|
| Editing by ID | Read, add, replace or remove any part of a program, including rules, tables and reports. Several changes can be applied together. Types, references and cycles are checked before saving. If another command is saving the same file, an edit waits for up to 10 seconds. |
| Finding parts | `find` prints the parts that match every given word, such as a name, an event or a value they read or change. More than 20 matches print only IDs. |
| Context by ID | `context` returns one part, the definitions it uses, the rules that run before and after it, the meaning of its built-in names and what a change affects, including across files. |
| Built-in help | `help` explains every built-in name, how to write each part and how to write a list of changes. |
| CRC-16 program | [crc16.zr](crc16.zr) runs in the interpreter or as a native binary built through LLVM IR. |
| Log analyzer | [analyzer.zr](analyzer.zr) matches Modbus RTU requests with responses and reports errors and latency. |
| Reference | [analyze.mts](analyze.mts) implements the same analyzer in TypeScript. Tests compare the two. |

**Current limits**

- The [edit commands](docs/design.md#edit-commands--수정-명령) cannot rename a part together with its references.
- [`context`](docs/design.md#context--맥락-조회) shows what a part does, but not why it was written that way. A program has no place for descriptions.
- A program is [one file](docs/design.md#one-program-one-file--프로그램-하나는-파일-하나). Only the `checksum` graph is separate. Two versions of a program cannot be merged by ID yet.
- If two commands `set` the same ID, the later one wins.
- On a small program, one `context` result can be close to the size of the whole file. Larger programs have not been measured.
- [Keyed tables](docs/design.md#keyed-tables--키별-표) hold only u64 values, and their rows cannot be removed before the end of the file.
- The log parser is handwritten C, and the compiler is written in TypeScript.
- Tests use synthetic logs. Field captures and Linux performance have not been measured.

## Quick start

Requires Node.js 26 and clang with C headers and a linker.

```sh
git clone https://github.com/bobaepapa/zera.git && cd zera

# Run, then build a native binary
./zera run crc16.zr 010300000002             # 0x0BC4
./zera build analyzer.zr -o analyzer
./analyzer examples/sample.log               # JSON report

# List IDs, find parts, read one node, edit a copy
./zera get crc16.zr
./zera find analyzer.zr rx malformed         # parts that match both words, as {"count":2,"parts":[...]}
./zera get crc16.zr step.poly                # {"id":"step.poly","type":"u16","instruction":["u16",40961]}
./zera context crc16.zr step.shifted         # the node, what it uses, what uses it and what its names mean
./zera help                                  # every name; add one, such as shr, to explain it
cp crc16.zr demo.zr
./zera set demo.zr main.seed '["u16",0]'
./zera edit demo.zr '[["add","main.zero",["u16",0]],["set","main.result",["fold","input","zero","update"]],["remove","main.seed"]]'

# Test
node --test test.mjs analyze.test.mjs zera.test.mjs
```

A rejected edit leaves the file unchanged and exits with code 2:

```console
$ ./zera set demo.zr step.feedback '["xor","odd","poly"]'
{"error":"step.feedback: odd must be u16"}
```

## How it works

```text
crc16.zr ───── check ──┬── interpreter
                       └── LLVM IR ──┐
                                     ├── clang ── native binary
analyzer.zr ── check ───── C rules ──┤
watch.h (log parser and runtime) ────┘
```

## Roadmap

Each stage has an exit condition. The next stage starts only when it is met.

| Stage | Build | Done when |
|---|---|---|
| **0. Alpha** ✅ | Graph checks, interpreter, native build, log analyzer | Native and TypeScript analyzers agree on the test suite |
| **1. Editable language** ✅ | Keyed tables, and adding, removing and editing every part of a program by ID | Per-device statistics can be added to `analyzer.zr` with the edit commands alone, with no compiler or runtime change |
| **2. Complete context** ✅ | A wider `context` and a `help` command ([design](docs/design.md#context--맥락-조회)) | An agent in a new session makes three changes chosen in advance correctly, using only `zera` commands and without reading `.zr` files, documentation or compiler and runtime source |
| **3. Edit-cost experiment** ← next | [`find`](docs/design.md#find--부분-찾기) ✅, then the same change requests given to agents in one Zera file, TypeScript split into files the usual way and one TypeScript file, on a small program as a baseline and on one with more than 100 rules | Results are published, including failures, and we decide whether to continue, redesign or stop |
| **4. Systems programming** | Replay of sanitized field logs, Linux benchmarks, long-running input | Results match independently labeled logs and memory stays bounded |
| **5. Backend development** | A live monitoring service using the same rules | Live and replayed results match, including after reconnects and overload |
| **6. Self-hosting** | The Zera compiler written in Zera | The compiler builds itself and passes the same tests |

**Every stage keeps context cheap.** A new language feature is finished only when its parts have IDs, `context` reports their references, and tests cover both. The [context rules](docs/design.md#context--맥락-조회) give the details.

### Stages 1 to 3, step by step

1. **Add keyed tables.** ✅ Let a program store and report values by a key such as channel and device address.
2. **Complete the edit commands.** ✅ Support adding, removing and editing every part of a program by ID, including rules, state, totals, tables and reports.
3. **Complete `context`.** ✅ Show rule order, indirect references, references between files and the meaning of built-in names. Add `zera help` for the vocabulary and the format of each part.
4. **Check it in a new session.** ✅ Three changes chosen before the work started were all made correctly, but each session read every rule and more text than the program holds. They also read the sample log outside `zera`, which the test rule did not allow. The [results](docs/progress.md#stage-2-results--2단계-결과) give the details.
5. **Find parts without an ID.** ✅ In stage 2, every session read the whole `rules` section because no command could find the parts it needed. `find` prints only the parts that match every word. A program stays [one file](docs/design.md#one-program-one-file--프로그램-하나는-파일-하나).
6. **Prepare the programs.** Keep the small program as a baseline and build a log analyzer with the same behavior and more than 100 rules in three forms: one Zera file, TypeScript split into several files the usual way, and one TypeScript file. The third shows whether a difference comes from the language or from having one file. If it does as well as Zera, the case for a new language is weaker. Zera can only build `watch` log analyzers today, so the results will not apply to backend programs in general.
7. **Write the experiment down first.** Fix the change requests, hidden tests, token accounting and decision thresholds before any run. Count the tokens and lookups spent on gathering context separately from the edit. Include changes that stage 1 was not designed around.
8. **Run it fairly.** Use the same model, tools, time limit and starting commit. Leave the repository history and tests out of the copies agents work on, because an earlier test had a table similar to one of the tasks. Use a fresh session for each run, alternate the order and repeat.
9. **Decide.** Count compiler and runtime changes as part of Zera's cost, and compare only correct results. If the decision is to continue, build [merging by ID](docs/design.md#one-program-one-file--프로그램-하나는-파일-하나).

## Learn more

- [Design](docs/design.md): motivation, graph format, instructions and native compilation
- [Alpha review guide](docs/progress.md): how to reproduce the alpha results and review the plan
- [Log analyzer](docs/analyzer.md): exact behavior, acceptance criteria and benchmark method
- [check.mts](check.mts): an earlier experiment that checks whether a forbidden state is reachable. Run it with `node check.mts examples/frame.json examples/crc-rule.json`.
