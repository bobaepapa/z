# Zera · Alpha review and roadmap / 알파 진행 상황과 개발 계획

2026-12-22 · [bobaepapa/zera](https://github.com/bobaepapa/zera) · [v0.1.0-alpha](https://github.com/bobaepapa/zera/tree/v0.1.0-alpha) · `a52779c` · MIT

**Zera can compile a working Modbus RTU log analyzer.** The central question is still open. Can an AI agent get the context for a correct change from Zera faster than from TypeScript, and finish the change with fewer tokens, retries and minutes?

**Zera로 Modbus RTU 로그 분석기를 빌드하고 실행할 수 있다.** 다음으로 확인할 것은 AI 에이전트가 TypeScript보다 Zera에서 수정에 필요한 맥락을 더 빨리 파악하고, 더 적은 토큰과 재시도, 더 짧은 시간으로 정확하게 수정할 수 있는지다.

## Start a Claude Code review / Claude Code에서 검토 시작

On a new computer with Git, Node.js 26, clang, the host C toolchain and Claude Code installed, run these commands from the parent directory. For an existing checkout, run `git pull --ff-only` on `main` instead of cloning again.

새 PC에 Git, Node.js 26, clang, 호스트용 C 개발 도구와 Claude Code가 설치돼 있으면 프로젝트를 둘 상위 디렉터리에서 아래 명령을 실행한다. 이미 저장소가 있다면 `main`에서 `git pull --ff-only`로 업데이트한다.

```console
git clone https://github.com/bobaepapa/zera.git ai-agent-language
cd ai-agent-language
claude
```

Open the repository root in Claude Code. Paste either prompt below. If you cloned the alpha tag, attach this document separately. It was written after the tag.

저장소 루트에서 Claude Code를 열고 아래 두 요청 중 하나를 붙여 넣는다. 이 문서는 알파 태그를 만든 뒤에 작성했으므로 태그만 받은 경우 문서 파일을 따로 첨부한다.

> Read @docs/progress.md. Review the alpha without editing tracked files. Confirm the revision, run the checks below and compare the TypeScript and native results. Try an independent counterexample. Cite files and lines, include minimal reproductions, and separate observed failures from untested risks. Review the proposed milestones and recommend the smallest next experiment. Report any checks you could not run.

> @docs/progress.md 를 읽고 추적 중인 파일을 수정하지 않은 채 알파 버전을 검토해 줘. 커밋을 확인하고 아래 검증을 실행한 뒤 TypeScript와 네이티브 결과를 대조해 줘. 독립적으로 반례도 하나 찾아봐. 실제로 재현된 문제와 아직 확인하지 못한 위험을 구분하고 파일·행 번호와 최소 재현 절차를 적어 줘. 개발 계획의 우선순위를 검토해 가장 작은 다음 실험을 추천하고, 실행하지 못한 검증도 알려 줘.

## What shipped / 구현 범위

| Area / 영역 | Implemented / 구현 내용 | Limits / 남은 제약 |
|---|---|---|
| Graph / 그래프 | JSON nodes, type and cycle checks, get/set by ID / 노드 ID로 조회·수정하고 타입과 순환 참조 검사 | Full graph revalidation / 매번 전체 그래프 검사 |
| CRC16 | Interpreter and LLVM IR backend / 인터프리터와 LLVM IR 코드 생성 | Byte input and u16 output / 바이트 입력과 u16 출력 |
| Analyzer / 분석기 | Zera rules match requests, track channel state and aggregate latency / Zera 규칙으로 요청 매칭, 채널 상태 관리, 지연 집계 | C parses watch records. Stream rules compile to C. / C가 로그를 읽고 스트림 규칙도 C로 변환 |
| Toolchain / 도구 | Node.js and clang build a host executable / Node.js와 clang으로 호스트용 실행 파일 생성 | Binaries use system libraries. Self-hosting is a future goal. / 실행 파일은 시스템 라이브러리를 쓰며 자체 컴파일러는 장기 목표 |

Trace a change through `zera.mts` (CLI and validation), `crc16.zr` and `native.mts` (CRC), then `analyzer.zr`, `stream.mts` and `watch.h` (events and reports). The independent reference is `analyze.mts`. The older reachability experiment in `check.mts` takes a CRC verdict as input.

코드를 검토할 때는 CLI와 검사를 맡는 `zera.mts`, CRC 계산을 맡는 `crc16.zr`와 `native.mts`, 이벤트와 집계를 맡는 `analyzer.zr`, `stream.mts`, `watch.h` 순으로 본다. 비교 기준은 `analyze.mts`다. 초기 도달 가능성 실험인 `check.mts`는 CRC 판정 결과를 입력으로 받는다.

## Reproduce / 재현 절차

Use Node.js 26, clang, host C headers and a linker. Run from the root in a POSIX shell. The temporary directory keeps binaries outside the checkout. Compare HEAD with the tag before attributing a failure to the alpha. At the tag, the language is named Z, the CLI is `./z`, graph files end in `.z` and the test file is `z.test.mjs`.

Node.js 26, clang, 호스트용 C 헤더와 링커가 필요하다. 저장소 루트에서 POSIX 셸로 실행한다. 바이너리는 임시 디렉터리에 만든다. 오류를 알파 버전 문제로 판단하기 전에 현재 커밋과 태그의 차이를 확인한다. 태그에서는 언어 이름이 Z, CLI가 `./z`, 그래프 확장자가 `.z`, 테스트 파일이 `z.test.mjs`다.

```sh
git rev-parse --short HEAD
git diff --stat v0.1.0-alpha HEAD
node --version
clang --version
node --test test.mjs analyze.test.mjs zera.test.mjs
node check.mts examples/frame.json examples/crc-rule.json
./zera check crc16.zr
./zera get crc16.zr step.poly
./zera run crc16.zr 010300000002
./zera check analyzer.zr
out=$(mktemp -d)
./zera build crc16.zr -o "$out/crc16"
"$out/crc16" 010300000002
./zera build analyzer.zr -o "$out/analyzer"
node analyze.mts examples/sample.log > "$out/ref.json" 2> "$out/ref.err"
"$out/analyzer" examples/sample.log > "$out/native.json" 2> "$out/native.err"
diff -u "$out/ref.err" "$out/native.err"
diff -u "$out/ref.json" "$out/native.json"
cat "$out/native.json" "$out/native.err"
```

Expected at the tag: 24 passing tests (later commits add more), reachability status `pass`, both graph checks exit 0, `step.poly` is u16 40961, and both CRC runs print `0x0BC4`. Both diffs should be empty. The sample intentionally contains a CRC error.

태그 기준으로 테스트 24개가 통과하고(이후 커밋에서는 더 많다) 도달 가능성 검사 결과는 `pass`다. 두 그래프 검사는 종료 코드 0, `step.poly`는 u16 값 40961, 두 CRC 실행 결과는 `0x0BC4`다. 두 diff 모두 출력이 없어야 한다. 예제에는 의도적으로 CRC 오류를 넣었다.

```text
{"requests":5,"responses":2,"exceptions":0,"timeouts":1,"crcErrors":1,"malformed":1,"unmatched":1,"dropped":2,"unsupported":0,"unresolved":2,"averageMs":40,"maxMs":50}
line 8: CRC CH1/slot1 RX
```

For an independent check, insert an unrelated device response between TX and RX. The pending request should survive. Replace RX with a dropped-record notice and check that unresolved increases while timeouts stays unchanged. Use a temporary copy.

추가로 임시 사본에서 TX와 RX 사이에 다른 장비의 응답을 넣어도 원래 요청이 유지되는지 본다. 정상 RX를 로그 누락 안내로 바꾸면 미확정 건수가 늘고 무응답 건수는 그대로여야 한다.

## Evidence / 검증 근거

The alpha passed on macOS ARM64 and [Ubuntu 24.04 CI](https://github.com/bobaepapa/zera/actions/runs/51044852988). On macOS, five fresh processes per implementation read 130,000 synthetic lines. Median elapsed time and peak RSS were 120 ms and 111.8 MiB for TypeScript, 20 ms and 1.72 MiB for the native analyzer. The measurements include startup and different parsers. The Unicode and file protection fixes came later. Remeasure the tagged binaries before quoting release performance.

알파 버전은 macOS ARM64와 Ubuntu 24.04 CI에서 통과했다. 이전 macOS 실험에서는 합성 로그 13만 줄을 구현별로 새 프로세스에서 5회 읽었다. 실행 시간과 최대 RSS의 중앙값은 TypeScript가 120 ms와 111.8 MiB, 네이티브가 20 ms와 1.72 MiB였다. 시작 비용과 파서 차이가 포함된 수치다. 이후 Unicode와 원본 보호 수정이 있었으므로 알파 버전의 성능을 인용하려면 태그 기준으로 다시 측정해야 한다.

## Roadmap for review / 검토할 개발 계획

**1. Editable language (done) / 수정할 수 있는 언어 (완료)**

Programs can store and report values by key, and commands add, remove and edit every part of a program by ID. The statistics below can be added to `analyzer.zr` with the edit commands alone, without changing the compiler or runtime. The experiment can therefore measure edits by ID instead of whole-file edits.

키별로 값을 저장하고 출력하는 표와, 프로그램의 모든 부분을 ID로 추가·삭제·수정하는 명령을 만들었다. 컴파일러와 런타임을 고치지 않고 수정 명령만으로 아래 통계를 `analyzer.zr`에 추가할 수 있다. 그래서 비교 실험에서 파일 전체 수정이 아니라 ID 단위 수정 비용을 잴 수 있다.

The `context` command returns a part, what it uses and what uses it. Stage 2 widened it. Instant context is the main goal, and [the rules in the design](design.md#context--맥락-조회) apply to every stage below.

`context` 명령은 한 부분과 그것이 참조하는 것, 그것을 참조하는 것을 보여 준다. 2단계에서 보여 주는 정보를 넓혔다. 맥락을 즉시 파악하게 하는 것이 주요 목표이며, [설계 문서의 규칙](design.md#context--맥락-조회)을 아래 모든 단계에 적용한다.

**2. Complete context (done) / 맥락 조회 완성 (완료)**

Extend `context` and add a `help` command, following the [design](design.md#context--맥락-조회). The stage is done when an agent in a new session makes three changes correctly with `zera` commands alone, without reading `.zr` files, documentation or compiler and runtime source. The changes below were chosen before the work started and differ from the stage 3 tasks.

[설계 문서](design.md#context--맥락-조회)에 따라 `context`를 확장하고 `help` 명령을 추가한다. 새 세션의 에이전트가 `.zr` 파일, 문서, 컴파일러와 런타임 소스를 읽지 않고 `zera` 명령만으로 수정 3건을 정확히 끝내면 완료다. 아래 수정 3건은 작업을 시작하기 전에 정했고 3단계 과제와 겹치지 않는다.

| Change / 수정 | Request / 요구사항 |
|---|---|
| A | Count a TX frame whose length is not 8 as `malformed` even if its function code is unsupported. Every other frame is classified as before<br>길이가 8이 아닌 TX 프레임은 지원하지 않는 function code여도 `malformed`로 센다. 나머지 프레임의 분류는 그대로 둔다 |
| B | Count a normal response that arrives more than 1000 ms after its request as `late`, not in `responses`. It ends the request and is left out of `averageMs`, `maxMs` and `unresolved`. Exceptions stay as they are<br>요청 후 1000 ms를 넘겨 도착한 정상 응답은 `responses` 대신 `late`로 센다. 요청은 끝난 것으로 보고 `averageMs`, `maxMs`, `unresolved`에서는 뺀다. 예외 응답은 그대로 둔다 |
| C | Also count CRC errors by direction as `crcErrorsTx` and `crcErrorsRx`. Keep the `crcErrors` total and the stderr lines<br>CRC 오류를 방향별로 `crcErrorsTx`, `crcErrorsRx`로도 센다. `crcErrors` 합계와 stderr 출력은 유지한다 |

Each change gets one new session that starts from the original `analyzer.zr` and has no project or user instructions. The result is compared with a report prepared in advance from a separate log. Reading a file any other way than through `zera` counts as a failure. Failed runs are recorded too. One run per change shows that the information is enough, not how often an agent succeeds.

수정마다 새 세션을 하나씩 쓴다. 원본 `analyzer.zr`에서 시작하고 프로젝트나 사용자 지침은 주지 않는다. 별도 로그로 미리 만든 보고서와 결과를 비교한다. `zera` 외의 방법으로 파일을 읽으면 실패로 본다. 실패한 실행도 기록한다. 수정마다 한 번씩만 실행하므로 정보가 충분한지는 알 수 있지만 성공률은 알 수 없다.

#### Stage 2 results / 2단계 결과

On 2026-12-23, three new sessions of Claude Opus 5.6 ran at `7b1f57b`, one per change. All three reports and stderr outputs matched the ones prepared in advance, and no session opened a `.zr` file, documentation or source outside `zera`. These were the only runs.

**The rule against reading files outside `zera` was not fully met.** All three sessions read `sample.log` with `head` and `wc`, and A also with `grep`. They had been told to work only through `zera`. The instructions named `.zr` files, documentation and source as things not to open, and described `sample.log` only as an example input to run the program on. The log holds nothing about the program or the language, so stage 2 is still counted as done.

2026-12-23에 커밋 `7b1f57b`에서 Claude Opus 5.6 새 세션 세 개로 수정마다 한 번씩 실행했다. 보고서와 stderr 출력은 세 건 모두 미리 준비한 결과와 일치했다. `zera`를 거치지 않고 `.zr` 파일, 문서, 소스를 연 세션은 없었다. 이 세 번이 실행한 전부다.

**`zera` 외의 방법으로 파일을 읽지 않는다는 기준은 다 지키지 못했다.** 세 세션 모두 `sample.log`를 `head`와 `wc`로 읽었고, A는 `grep`도 썼다. 세션에는 `zera` 명령으로만 작업하라고 지시했다. 열지 말라고 이름을 든 것은 `.zr` 파일, 문서, 소스였고, `sample.log`는 실행해 볼 수 있는 예제 입력이라고만 알려 줬다. 이 로그에는 프로그램이나 언어에 대한 정보가 없으므로 2단계는 완료한 것으로 본다.

| Change / 수정 | Result / 결과 | `zera` commands / 명령 수 | `help` | `context` | Text returned / 받은 출력 | Output tokens / 출력 토큰 | Time / 시간 |
|---|---|---:|---:|---:|---:|---:|---:|
| A | Correct / 정확 | 39 | 19 | 6 | 13.7 KB | 4,625 | 53 s |
| B | Correct / 정확 | 46 | 26 | 6 | 20.1 KB | 3,581 | 34 s |
| C | Correct / 정확 | 37 | 20 | 2 | 12.5 KB | 3,595 | 35 s |

The text returned includes the output of `ls`, `head`, `wc` and `grep`. Commands that were denied permission are not counted.

받은 출력에는 `ls`, `head`, `wc`, `grep`의 출력도 들어 있다. 권한이 거부된 명령은 세지 않았다.

**The information is enough, but gathering it is not cheap yet.**

**정보는 충분하지만, 정보를 얻는 비용은 아직 작지 않다.**

- Every session read the whole `rules` section with `get` instead of relying on `context` alone. Each received more text than `analyzer.zr` holds (3.2 KB). About half of the commands were `help`, the cost of learning a language that is not in the model's training data.<br>
  모든 세션이 `context`만 쓰지 않고 `get`으로 `rules` 섹션 전체를 읽었다. 받은 출력도 모두 `analyzer.zr` 크기(3.2 KB)보다 많았다. 명령의 절반가량은 `help`였다. 모델이 학습하지 않은 언어를 배우는 데 드는 비용이다.
- All three first tried `analyze analyzer.zr` to run the program. It accepts only a checksum graph, and the error at the time, `main: expected block`, did not point to `run`.<br>
  세 세션 모두 프로그램을 실행하려고 `analyze analyzer.zr`을 먼저 시도했다. 이 명령은 체크섬 그래프만 받으며, 당시 오류 메시지 `main: expected block`만 봐서는 `run`을 써야 한다는 것을 알 수 없었다.
- After these runs, the `analyze` error was changed to give the `run` command, and `help` now takes several names or a whole kind at once. The effect has not been measured.<br>
  시험이 끝난 뒤 `analyze` 오류에 `run` 명령을 안내하도록 고쳤고, `help`에 여러 이름이나 묶음 이름을 한 번에 줄 수 있게 했다. 효과는 아직 재지 않았다.
- C needed one retry because a total cannot be added before another one. A used `context` with a name instead of an ID.<br>
  C는 total을 다른 total 앞에 넣으려다 한 번 다시 시도했다. A는 `context`에 ID 대신 이름만 썼다.
- A could not test its change, because the session was not allowed to write a new log. B and C passed one through stdin.<br>
  A는 새 로그를 만들 권한이 없어 수정한 동작을 시험하지 못했다. B와 C는 stdin으로 로그를 넣어 시험했다.

Stage 3 should show whether `context` replaces reading whole sections when the program is too large to read.

프로그램이 커서 통째로 읽기 어려울 때 `context`가 섹션 전체를 읽는 일을 대신하는지는 3단계에서 확인한다.

**3. Editing cost experiment (next) / 수정 비용 비교 (다음 단계)**

The first task is done: [`find`](design.md#find--부분-찾기) prints the parts that match every given word, so an agent that does not know an ID no longer has to read a whole section. A Zera program stays [one file](design.md#one-program-one-file--프로그램-하나는-파일-하나).

첫 작업인 [`find`](design.md#find--부분-찾기)는 끝났다. 입력한 단어가 모두 맞는 부분만 출력하므로, ID를 모르는 에이전트가 섹션 전체를 읽지 않아도 된다. Zera 프로그램은 [파일 하나](design.md#one-program-one-file--프로그램-하나는-파일-하나)로 유지한다.

Give the same change requests on two programs. The small one stays as a baseline, because a small file can simply be read whole. The large one is a log analyzer with the same behavior and more than 100 rules. Compare three forms:

같은 변경을 두 프로그램에 요청한다. 작은 파일은 통째로 읽으면 되므로 작은 프로그램은 기준값으로 그대로 둔다. 큰 프로그램은 규칙이 100개가 넘는 같은 기능의 로그 분석기다. 비교 대상은 세 가지다.

- One Zera file.<br>
  Zera 파일 하나.
- TypeScript split into several files the usual way.<br>
  일반적인 방식으로 나눈 TypeScript 여러 파일.
- One TypeScript file. This shows whether a difference comes from the language or from putting everything in one file. If it does as well as Zera, the case for a new language is weaker.<br>
  TypeScript 파일 하나. 차이가 언어 때문인지 파일을 합쳤기 때문인지 구분하려고 넣는다. 결과가 Zera만큼 좋으면 새 언어가 필요한 이유가 약해진다.

**Limit.** Zera can only build `watch` log analyzers today, so the results cannot be taken as results for backend programs in general.

**한계.** 지금은 `watch` 로그 분석기만 만들 수 있으므로 일반 백엔드에 대한 결과로 볼 수 없다.

Leave the repository history and tests out of the copies used in the experiment. An earlier test had a table similar to one of the tasks. If the decision after the experiment is to continue, build [merging by ID](design.md#one-program-one-file--프로그램-하나는-파일-하나).

실험용 사본에서는 저장소 이력과 테스트를 뺀다. 예전 테스트에 과제와 비슷한 표가 있었기 때문이다. 실험 뒤 계속하기로 하면 [ID 단위 병합](design.md#one-program-one-file--프로그램-하나는-파일-하나)을 만든다.

Add statistics by channel and device address. Merge slots with the same address within a channel, keep channels separate and preserve global totals. Prepare hidden tests first. Give independent sessions the same requirement, model, tool access and time budget. Start from the same tag. Record input/output tokens, retries, elapsed time, missed cases and changes to the compiler or runtime. Include tooling work in the cost. Record the tokens and lookups spent on gathering context separately. Repeat with reversed order and compare only correct outputs. Add change requests that stage 1 was not designed around, and fix the decision thresholds before the first run.

채널·장비 주소별 통계를 추가한다. 같은 채널에서 주소가 같으면 슬롯이 달라도 합산하고, 채널이 다르면 분리한다. 기존 전체 통계는 유지한다. 독립 검증용 테스트를 먼저 준비한다. 같은 태그에서 시작한 별도 세션에 같은 요구사항과 모델, 도구 권한, 제한 시간을 적용한다. 입출력 토큰, 재시도, 소요 시간, 놓친 사례와 컴파일러·런타임 변경량을 기록한다. 도구 수정 비용도 포함한다. 맥락을 파악하는 데 쓴 토큰과 조회 횟수는 따로 기록한다. 순서를 바꿔 반복하고 정확한 결과끼리 비교한다. 1단계에서 염두에 두지 않은 변경 과제도 넣고, 판단 기준 수치는 첫 실행 전에 정한다.

**Decision / 판단 기준** — If tool changes dominate, review the missing language operations first. If editing the graph dominates, compare node-level edits with whole-file edits. Initial implementation token counts are unavailable.

도구 수정에 비용이 집중되면 부족한 언어 기능을 먼저 검토한다. 그래프 편집 비용이 크면 노드 단위 수정과 파일 전체 수정을 비교한다. 최초 구현의 토큰 기록은 없다.

**4. Systems programming / 시스템 프로그래밍** — Replay sanitized field captures locally, benchmark Linux and test long-running input with bounded memory. Compare error locations and request outcomes against independently labeled cases.

민감한 정보를 제거한 실장비 로그를 로컬에서 재생하고 Linux 성능과 장시간 입력 시 메모리 사용량을 측정한다. 별도로 판정한 오류 위치와 요청 결과를 대조한다.

**5. Backend development / 백엔드 개발** — Prototype a live monitoring service that reuses the same rules. Compare replay and live results, then evaluate reconnects, backpressure and per-device state cleanup.

같은 규칙을 사용하는 실시간 모니터링 서비스를 시범 구현한다. 파일 재생 결과와 실시간 결과가 일치하는지 확인하고 재연결, 처리량 초과, 장비별 상태 정리를 검토한다.

**6. Compiler independence / 컴파일러 독립** — Identify which parts of the TypeScript compiler Zera can express, then test a self-hosted build. Evaluate a dedicated machine-code backend separately.

현재 TypeScript 컴파일러 중 Zera로 표현할 수 있는 부분부터 파악하고 Zera로 컴파일러 자체를 빌드하는 실험을 한다. 자체 기계어 생성 backend는 별도로 검토한다.

[Design / 설계](https://github.com/bobaepapa/zera/blob/v0.1.0-alpha/docs/design.md) · [Analyzer criteria / 분석 기준](https://github.com/bobaepapa/zera/blob/v0.1.0-alpha/docs/analyzer.md)
