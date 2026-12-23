# A programming language for AI agents · AI 에이전트를 위한 프로그래밍 언어

**Zera is designed for AI agents to understand instantly.** Agents write and edit every program. One small query should give an agent the context it needs for a correct change, without parsing the files around it.

**Zera는 AI 에이전트가 맥락을 즉시 파악하도록 설계한 언어다.** 프로그램은 모두 에이전트가 작성하고 수정한다. 작은 조회 한 번으로 올바른 수정에 필요한 맥락을 얻고, 주변 파일을 파싱하지 않아도 되게 하는 것이 목적이다.

## Motivation · 취지

**Existing languages make an agent rebuild context by parsing files.** To change one function, it follows imports to types, helpers and configuration, then searches for callers. It opens many files to use a few lines from each, and repeats much of this in a new session.

**기존 언어에서는 에이전트가 여러 파일을 파싱해 맥락을 다시 만들어야 한다.** 함수 하나를 고치려면 import를 따라 타입, 보조 함수, 설정을 찾고, 그 함수를 호출하는 곳도 검색한다. 파일마다 몇 줄만 필요한데도 여러 파일을 열어야 하고, 세션이 바뀌면 같은 일을 대부분 반복한다.

**Those languages evolved for people.** Portability, protection from human mistakes and reuse save human effort, and each can cost productivity or performance. A portable runtime adds startup time and memory. Layers built for reuse spread one behavior across many files.

**기존 언어는 사람에게 맞춰 발전했다.** 이식성, 실수 방지, 재사용성은 사람의 수고를 줄여 주지만 생산성이나 성능을 희생할 수 있다. 이식성을 위한 런타임은 시작 시간과 메모리를 더 쓴다. 재사용을 위해 나눈 계층은 동작 하나를 여러 파일에 흩어 놓는다.

**Agents have a different strength.** They take in context far faster than people, as long as it reaches them directly. Zera is therefore designed around delivering that context, and reconsiders each human-oriented feature by what it costs an agent and the running program.

**에이전트의 강점은 다르다.** 필요한 정보가 바로 주어지면 사람보다 훨씬 빠르게 맥락을 파악한다. 그래서 Zera는 맥락을 바로 전달하는 것을 중심으로 설계하고, 사람을 위해 만든 기능은 에이전트의 작업 비용과 실행 성능을 기준으로 다시 검토한다.

## Goals · 목표

**The main goal is instant context.** From one small query, an agent should learn what a part does, when it runs, what it uses and what a change affects. We measure the tokens and lookups needed before the first correct edit, including any documentation the agent has to read.

**주요 목표는 맥락을 즉시 파악하게 하는 것이다.** 작은 조회 한 번으로 그 부분이 무엇을 하는지, 언제 실행되는지, 무엇을 참조하는지, 바꾸면 어디에 영향이 가는지 알 수 있어야 한다. 첫 번째 올바른 수정을 하기 전까지 쓴 토큰 수와 조회 횟수를 측정하며, 에이전트가 읽어야 하는 문서도 포함한다.

The other goals follow from it. When one conflicts with instant context, instant context wins unless measurements show otherwise.

나머지 목표는 여기에서 나온다. 맥락 파악과 충돌하면 측정 결과가 다르게 나오지 않는 한 맥락 파악을 우선한다.

- **Cheaper changes.** Measure tokens read and written, retries and time to finish one verified change.<br>
  **수정 비용을 줄인다.** 변경 한 건을 검증까지 마치는 데 든 토큰 수, 재시도 횟수, 시간을 측정한다.
- **Cheaper fixes.** An error is context too. It names the failed rule and location, plus a reproducing input or path when possible.<br>
  **오류를 고치는 비용을 줄인다.** 오류 메시지도 맥락이다. 위반한 규칙과 위치를 알려 주고, 가능하면 오류가 발생하는 입력이나 실행 경로도 보여 준다.
- **No runtime cost for human convenience.** Generate code for each target instead of paying for a portable runtime. Measure run time and memory on the real target.<br>
  **사람의 편의를 위해 실행 성능을 희생하지 않는다.** 이식성을 위한 런타임을 두는 대신 타깃별 코드를 생성한다. 실행 시간과 메모리 사용량은 실제 타깃에서 측정한다.
- **Same behavior on every target.** Generating code per target is safe only if the results agree, so define shared checks once and run them everywhere.<br>
  **모든 타깃에서 같은 동작을 확인한다.** 타깃별로 코드를 생성하려면 결과가 같아야 하므로, 공통 검사를 한 곳에 적고 모든 타깃에서 실행한다.

**The first adoption goal is to replace existing languages with Zera for systems programming and backend development.** We evaluate systems programming with a Linux CLI that processes captured traffic, then backend development with a service that analyzes traffic in real time. Each is compared with an implementation in an existing language.

**첫 도입 목표는 시스템 프로그래밍과 백엔드 개발에서 기존 언어를 Zera로 대체하는 것이다.** 시스템 프로그래밍은 저장된 통신 로그를 처리하는 Linux CLI로, 백엔드 개발은 통신 데이터를 실시간으로 분석하는 서비스로 평가한다. 두 과제 모두 기존 언어로 만든 구현과 비교한다.

## Zera v0.1

The first target is a Linux CLI. We have a TypeScript reference and synthetic inputs for the [log analyzer](analyzer.md). Field captures and Linux benchmarks are still pending.

첫 실행 환경은 Linux CLI다. [통신 로그 분석기](analyzer.md)의 TypeScript 기준 구현과 합성 로그를 준비했다. 실제 장비 로그 검증과 Linux 성능 측정은 남아 있다.

Agents inspect nodes by ID and edit parts of a typed graph. The first interpreter evaluates the graph directly. The long-term goal is to recheck only affected nodes and report the cause of each error.

프로그램은 타입이 있는 그래프로 저장한다. 에이전트는 고유 ID로 필요한 노드와 의존 관계를 조회하고 변경한 부분만 수정한다. 검사기는 변경의 영향을 받는 범위를 확인하고 오류가 있는 노드와 원인을 반환한다. 첫 버전은 인터프리터가 그래프를 직접 실행한다.

### Native compilation · 네이티브 컴파일

The TypeScript compiler shares validation with the interpreter. It emits LLVM IR with functions for nodes, branches for choices and loops carrying an index and accumulator. Clang optimizes, generates machine code and links the binary.

Zera 자체 컴파일러로 독립 실행 파일을 만드는 것이 장기 목표다. 우선 TypeScript로 작성한 컴파일러가 인터프리터와 같은 그래프 검사를 거쳐 LLVM IR을 생성한다. 각 노드는 함수로, 조건 선택은 분기로, 반복은 인덱스와 누적값을 갱신하는 루프로 변환한다. clang이 최적화와 기계어 생성, 링크를 맡는다.

The generated `z_run` takes a byte pointer and a 64-bit length and returns the u16 result widened to 32 bits. The [C entry point](../native.c) decodes command-line input and prints the result. The binary uses host system libraries.

생성한 함수 `z_run`은 입력 바이트의 주소와 64비트 길이를 받고 u16 결과를 32비트로 확장해 반환한다. [C 진입점](../native.c)은 명령행 인자를 바이트로 바꾸고 결과를 출력한다. 실행 파일은 호스트 시스템 라이브러리를 사용한다.

The long-term goals are to build the compiler with Zera itself and implement a native code generator.

이후 컴파일러를 Zera로 옮겨 자기 자신을 빌드하고, 자체 기계어 생성 backend를 개발하는 것을 목표로 한다.

### Stream programs · 스트림 프로그램

In [analyzer.zr](../analyzer.zr), `stream: "watch"` consumes one event per line. [watch.h](../watch.h) parses records and stores channel state. The compiler emits LLVM IR for the sibling checksum graph and [generates C](../stream.mts) for rules and aggregation. Clang links both parts.

[analyzer.zr](../analyzer.zr)의 `stream: "watch"`는 한 줄씩 이벤트를 받는다. [watch.h](../watch.h)가 줄을 해석하고 채널별 상태를 보관한다. 같은 디렉터리의 `checksum` 그래프는 LLVM IR로, 이벤트 규칙과 집계식은 [스트림 컴파일러](../stream.mts)가 C로 변환한다. clang이 두 부분을 함께 빌드한다.

- `state` holds per-channel u64 values. `totals` holds file-wide u64 values. All start at zero.<br>
  `state`는 채널마다, `totals`는 파일 전체에 하나씩 두는 u64 변수다. 모두 0에서 시작한다.
- `nodes` defines expressions over the incoming event and state. Inspect one with `./zera get analyzer.zr nodes.paired`. Frame bytes occupy `b0` through `b255`, with zero padding.<br>
  `nodes`는 이벤트를 받았을 때의 상태와 입력을 참조하는 식이다. `./zera get analyzer.zr nodes.paired`로 이름과 타입, 식을 확인한다. `b0`부터 `b255`까지는 프레임 바이트이며 프레임 뒤는 0으로 채운다.
- `rules` is an ordered object of named rules. Each has `on` (event kind), `when` (Boolean predicate), `set` (assignments) and an optional `then` (action). The first match wins unless `then` is `continue`. Expressions read values from the start of the event.<br>
  `rules`는 이름을 붙인 규칙을 순서대로 담은 객체다. 규칙마다 `on`(이벤트 종류), `when`(bool 조건), `set`(변경할 변수와 식)을 쓰고, 필요하면 `then`(동작)을 더한다. 위에서부터 첫 번째로 맞는 규칙을 실행한다. `then`이 `continue`이면 다음 규칙도 검사한다. 모든 식은 이 이벤트의 첫 변경 전 값을 읽는다.
- `frame` matches TX and RX. `reset` clears the current channel, or all channels if none is known. `diagnose` writes the CRC error location to stderr.<br>
  `frame`은 TX와 RX에 모두 적용된다. `reset`은 해당 채널의 상태를 초기화한다. 채널을 특정할 수 없는 이벤트에서는 모든 채널을 초기화한다. `diagnose`는 CRC 오류 위치를 stderr에 쓴다.
- `report` produces JSON from totals at EOF. A zero denominator in `ratio` or a zero first argument in `when` yields null.<br>
  `report`는 파일 끝에서 전체 집계값으로 JSON을 만든다. `ratio`의 분모가 0이거나 `when`의 첫 값이 0이면 null을 출력한다.

### Keyed tables · 키별 표

`state` is per channel and `totals` is per file. A table keeps u64 values for each key that appears in the log. This example counts requests by Modbus function code. Existing rules and fields are omitted.

`state`는 채널마다, `totals`는 파일 전체에 하나씩 값을 둔다. 표는 로그에 나온 키마다 u64 값을 따로 저장한다. 아래는 Modbus function code별로 요청을 세는 예다. 기존 규칙과 필드는 생략했다.

```json
{
  "tables": {
    "functions": {
      "keys": {"code": "u64"},
      "values": ["requests", "responses", "timeouts", "total"],
      "limit": 256
    }
  },
  "rules": {
    "timeout": {"on": "silence", "when": "paired", "set": {
      "functions": {"key": ["state.fn"], "set": {"timeouts": ["add", "functions.timeouts", 1]}}
    }},
    "request": {"on": "tx", "when": true, "set": {
      "functions": {"key": ["b1"], "set": {"requests": ["add", "functions.requests", 1]}}
    }},
    "response": {"on": "rx", "when": true, "set": {
      "functions": {"key": ["state.fn"], "set": {
        "responses": ["add", "functions.responses", 1],
        "total": ["add", "functions.total", "elapsed"]
      }}
    }}
  },
  "report": {
    "byFunction": ["rows", "functions", {
      "code": "functions.code",
      "requests": "functions.requests",
      "timeouts": "functions.timeouts",
      "averageMs": ["ratio", "functions.total", "functions.responses"]
    }]
  }
}
```

With these entries added to the analyzer, the [sample log](../examples/sample.log) should add this field to the report:

분석기에 이 항목들을 추가하면 [합성 로그](../examples/sample.log)의 보고서에 다음 필드가 추가되어야 한다.

```json
{"byFunction":[{"code":3,"requests":3,"timeouts":0,"averageMs":30},{"code":4,"requests":2,"timeouts":1,"averageMs":50}]}
```

**Declaration · 선언**

- `keys` lists one or more key columns in order. A column is `u64` or `text`. The only `text` value is the event's `channel`, which can be used only as a key.<br>
  `keys`에는 키 열을 순서대로 하나 이상 적는다. 타입은 `u64` 또는 `text`다. `text`로 쓸 수 있는 값은 이벤트의 `channel`뿐이며 키로만 쓴다.
- `values` lists u64 columns that start at zero. Key and value names must differ within a table. A table name cannot match a total, node or built-in name.<br>
  `values`에는 0에서 시작하는 u64 열을 적는다. 한 표 안에서 키와 값의 이름은 서로 달라야 한다. 표 이름은 `totals`, 노드, 기본 제공 이름과 겹칠 수 없다.
- `limit` is required and sets the maximum number of rows, from 1 to 65535.<br>
  `limit`은 반드시 적는다. 최대 행 수이며 범위는 1~65535다.

**Updates · 갱신**

- Each rule names the row it updates, because the same key can come from different places. The function code is `b1` in a request but `state.fn` when no response arrives.<br>
  갱신할 행의 키는 규칙마다 지정한다. 같은 키라도 이벤트에 따라 값을 읽는 곳이 다르기 때문이다. function code는 요청에서는 `b1`, 무응답에서는 `state.fn`에 있다.
- `key` has one expression per key column. The first update to a key creates its row. A rule can update one row per table.<br>
  `key`에는 키 열마다 식을 하나씩 적는다. 처음 나온 키를 갱신하면 행이 생긴다. 규칙 하나는 표마다 한 행만 갱신할 수 있다.
- `table.column` refers to the selected row and is valid only inside `set`. Nodes, predicates and `key` cannot read tables. As with totals, expressions read values from the start of the event, even after a `continue` rule.<br>
  `표.열`은 선택한 행의 값이며 `set` 안에서만 쓸 수 있다. 노드, 조건, `key`에서는 표를 읽을 수 없다. `totals`와 마찬가지로 `continue` 규칙을 거친 뒤에도 이벤트 시작 시점의 값을 읽는다.
- `reset` does not clear tables. Rows last until the end of the file, so a gap in the log does not erase statistics.<br>
  `reset`은 표를 지우지 않는다. 행은 파일 끝까지 남으므로 로그가 누락돼도 통계는 유지된다.
- Adding a row beyond `limit` stops the program with exit code 2. It names the table and log line on stderr and prints no report.<br>
  행 수가 `limit`을 넘으면 종료 코드 2로 끝낸다. stderr에 표 이름과 로그 행 번호를 쓰고 보고서는 출력하지 않는다.

**Report · 출력**

- `rows` prints an array with one object per row, or `[]` for an empty table. Its fields can use the row's columns, totals, `ratio` and `when`.<br>
  `rows`는 행마다 객체 하나를 담은 배열을 출력한다. 표가 비어 있으면 `[]`이다. 각 필드에는 그 행의 열과 `totals`, `ratio`, `when`을 쓸 수 있다.
- Rows are sorted by key columns in declaration order. `u64` keys sort by value. `text` keys sort by numeric value, then by length, so channels `1`, `01`, `2` and `10` appear in that order and `1` and `01` stay separate.<br>
  행은 선언한 키 열 순서로 정렬한다. `u64`는 값 순이다. `text`는 숫자로 읽은 값, 길이 순이다. 채널은 `1`, `01`, `2`, `10` 순으로 나오며 `1`과 `01`은 서로 다른 키다.
- A `text` column prints as a JSON string. An event without a channel uses a `null` key, which sorts first.<br>
  `text` 열은 JSON 문자열로 출력한다. 채널이 없는 이벤트의 키는 `null`이며 맨 앞에 온다.

**Not covered yet · 아직 정하지 않은 것**

- Removing rows before the end of the file. The live monitoring service in stage 5 will need it.<br>
  파일이 끝나기 전에 행을 지우는 방법. 5단계의 실시간 모니터링 서비스에서 필요하다.

### One program, one file · 프로그램 하나는 파일 하나

A Zera program is one file, and there is no plan to split one across files. Splitting helps people, who find a long file hard to read. An agent looks up parts by ID, so the length of the file does not matter to it in the same way, and one file keeps every reference within reach of one query.

Zera 프로그램 하나는 파일 하나이며, 여러 파일로 나누는 기능은 만들지 않는다. 파일을 나누는 것은 긴 파일을 읽기 어려운 사람을 위한 방식이다. 에이전트는 ID로 필요한 부분을 조회하므로 파일 길이가 사람만큼 문제가 되지 않는다. 파일이 하나이면 조회 한 번으로 모든 참조를 찾을 수 있다.

- Only a graph that several programs share is a separate file, as `checksum` is.<br>
  여러 프로그램이 함께 쓰는 그래프만 `checksum`처럼 다른 파일에 둔다.
- Storing one program in several files, or importing parts, will be reconsidered if simultaneous edits or reuse become a real problem.<br>
  프로그램 하나를 여러 파일에 나눠 저장하는 방법과 import는 동시 수정이나 재사용이 실제로 문제가 되면 다시 검토한다.

**Merging by ID, not implemented yet · ID 단위 병합 (아직 구현하지 않음)**

With one file, two branches often change lines near each other. We compared git with trial code that merges by ID:

파일이 하나이면 두 브랜치가 가까운 줄을 함께 고치는 일이 많다. git 병합과 ID 단위로 병합하는 시험 코드를 비교했다.

| Pairs of edits / 수정 쌍 | git | By ID / ID 단위 |
|---|---:|---:|
| 3 pairs of stage 2 results / 2단계 결과물 3쌍 | 1 conflict / 1쌍 충돌 | 0 conflicts / 충돌 없음 |
| 600 generated pairs / 임의로 만든 수정 600쌍 | about 53% conflict / 약 53% 충돌 | about 1% conflict / 약 1% 충돌 |

For the three stage 2 pairs, each program merged by ID passed the tests of both changes. We chose the kinds of edits in the generated pairs, so these are not real conflict rates. The trial code also does not check rule order, and checking it will report more conflicts.

2단계 결과물 3쌍은 ID 단위로 합친 프로그램이 양쪽 수정의 시험을 모두 통과했다. 임의로 만든 수정은 종류를 우리가 골랐으므로 실제 충돌 비율이 아니다. 시험 코드는 규칙 순서도 확인하지 않는다. 순서까지 확인하면 충돌은 더 많아진다.

If the stage 3 experiment leads to a decision to continue, `zera merge` will be built along these lines:

3단계 실험 뒤 계속하기로 하면 `zera merge`를 다음 방향으로 만든다.

- Report a real conflict by ID, and run every check on the merged program.<br>
  진짜 충돌은 ID로 알리고, 합친 프로그램은 전체 검사를 한다.
- If both sides insert rules for the same event at the same place, report it instead of choosing an order.<br>
  양쪽이 같은 이벤트의 규칙을 같은 자리에 넣었으면 순서를 자동으로 정하지 않고 알린다.
- Run it from git as a merge driver. The merge button on the GitHub website does not run merge drivers.<br>
  git merge driver로 등록해 git이 실행하게 한다. GitHub 웹의 merge 버튼은 merge driver를 실행하지 않는다.
- Two edits can merge cleanly and still contradict each other in meaning. Only tests can find that.<br>
  충돌 없이 합쳐져도 두 수정의 뜻이 어긋날 수 있다. 이런 문제는 테스트로만 찾을 수 있다.

### Find · 부분 찾기

`find file word...` prints the parts that match every word. Use it when you do not know an ID, then look at the ID with `context` before an edit. In stage 2, all three agents read the whole `rules` section because no command could do this.

`find file word...`는 모든 단어가 맞는 부분을 출력한다. ID를 모를 때 `find`로 찾고, 수정하기 전에 그 ID를 `context`로 확인한다. 2단계에서는 이런 명령이 없어 에이전트 세 개가 모두 `rules` 섹션 전체를 읽었다.

```console
$ ./zera find analyzer.zr rx malformed
{"count":2,"parts":[{"id":"rules.invalid","value":{"on":"frame","when":"invalid","set":{"malformed":["add","malformed",1]}}},{"id":"rules.badResponse","value":{"on":"rx","when":["or","exception",["not","validResponse"]],"set":{"malformed":["add","malformed",1]}}}]}
$ ./zera find crc16.zr step xor
{"count":1,"parts":[{"id":"step.feedback","type":"u16","instruction":["xor","shifted","poly"]}]}
```

`rules.invalid` matches `rx` because its event is `frame`, which means `tx` or `rx`.

`rules.invalid`의 이벤트는 `frame`이고 `frame`은 `tx` 또는 `rx`를 뜻하므로 `rx`로도 찾을 수 있다.

**What is searched · 찾는 대상**

In a stream program, `find` looks at `checksum` and at each name in `state`, `totals`, `tables`, `nodes`, `rules` and `report`. In a graph program it looks at each `BLOCK.NODE`. Parts are printed in program order. It does not search other files, and the program must pass every check, as with `get`.

스트림 프로그램에서는 `checksum`과 `state`, `totals`, `tables`, `nodes`, `rules`, `report`에 있는 이름 하나하나가 찾는 대상이다. 그래프 프로그램에서는 `BLOCK.NODE` 하나하나가 대상이다. 프로그램에 적힌 순서로 출력한다. 다른 파일은 찾지 않으며, `get`과 마찬가지로 프로그램이 전체 검사를 통과해야 한다.

**When a word matches · 단어가 맞는 조건**

A word matches a part if any of these is true. An argument with spaces counts as several words.

아래 중 하나라도 해당하면 단어가 맞는 것으로 본다. 인자 하나에 공백이 있으면 여러 단어로 나눈다.

- It is the name of the section or block, such as `rules` or `step`.<br>
  섹션이나 블록의 이름과 같다. 예: `rules`, `step`.
- It appears in the name of the part, in upper or lower case. The section name is not searched this way, so `total` does not match everything in `totals`. A word with a dot, such as `rules.crc`, is looked up in the whole `SECTION.NAME`.<br>
  부분의 이름에 들어 있다. 대소문자는 구분하지 않는다. 섹션 이름은 이렇게 찾지 않으므로 `total`이 `totals`의 모든 항목과 맞지는 않는다. `rules.crc`처럼 점이 있는 단어는 `SECTION.NAME` 전체에서 찾는다.
- It is the exact name of something the part reads or changes: its ID, the way a program writes it (`state.pending`, `functions.code`), its last name (`pending`, `code`), a table (`functions`) or the body block of a loop (`update`). A `reset` changes every state value, so `pending` finds it. A part that reads `crcOk` also matches `checksum`.<br>
  그 부분이 읽거나 바꾸는 것의 이름과 정확히 같다. ID, 프로그램에 쓰는 표기(`state.pending`, `functions.code`), 마지막 이름(`pending`, `code`), 표 이름(`functions`), 반복 본문 블록의 이름(`update`)을 쓸 수 있다. `reset`은 모든 state 값을 바꾸므로 `pending`으로 찾으면 나온다. `crcOk`를 읽는 부분은 `checksum`으로도 찾을 수 있다.
- It is the exact name of a column of the table, or of an output field of the `rows` report field.<br>
  표의 열 이름이나 `rows` 보고서 필드의 출력 필드 이름과 정확히 같다.
- It is the exact name of a built-in name used in the part: an event, event value, action, operator, report operator, instruction or graph value. This includes operators that `terms` leaves out, such as `add`. `b1` matches parts that read `b1`, and `bN` matches parts that read any frame byte. `rx` and `tx` also match `frame` rules, and `frame` matches `tx` and `rx` rules. A rule without `then` matches `stop`.<br>
  그 부분에 쓰인 기본 제공 이름과 정확히 같다. 이벤트, 이벤트 값, 동작, 연산자, 보고서 연산자, instruction, 그래프 값이 해당한다. `add`처럼 `terms`에서 빼는 연산자도 찾을 수 있다. `b1`은 `b1`을 읽는 부분과, `bN`은 프레임 바이트를 하나라도 읽는 부분과 맞는다. `rx`와 `tx`는 `frame` 규칙과도, `frame`은 `tx`, `rx` 규칙과도 맞는다. `then`이 없는 규칙은 `stop`과 맞는다.

Rule field names such as `on` and `set`, and numbers, are not searched.

`on`, `set` 같은 규칙 필드 이름과 숫자는 찾지 않는다.

**Output · 출력**

- Up to 20 parts: `{"count": N, "parts": [...]}`. Each part is printed as `get` prints it.<br>
  20개까지는 `{"count": N, "parts": [...]}`로 출력한다. 각 부분은 `get`과 같은 형식이다.
- More than 20: `{"count": N, "ids": [...], "hint": "..."}`. Add a word to narrow the search.<br>
  20개를 넘으면 `{"count": N, "ids": [...], "hint": "..."}`로 ID만 출력한다. 단어를 더해 범위를 좁힌다.
- No match: `{"count": 0, "parts": []}` with exit code 0. A search without any word fails with exit code 2.<br>
  맞는 부분이 없으면 `{"count": 0, "parts": []}`를 출력하고 종료 코드는 0이다. 단어가 하나도 없으면 종료 코드 2로 실패한다.

**Size · 크기**

The large program here is `analyzer.zr` with 9 copies of its 15 rules added under new names, 150 rules in all. The copies are alike, so a real program of this size can give different results.

여기서 큰 프로그램은 `analyzer.zr`의 규칙 15개에 이름만 바꾼 복사본 9벌을 더해 150개로 만든 것이다. 복사본끼리 내용이 같으므로 실제 큰 프로그램에서는 결과가 다를 수 있다.

| Command / 명령 | `analyzer.zr`, 3.2 KB | 150 rules / 규칙 150개, 19.9 KB |
|---|---:|---:|
| `get file rules` | 1.6 KB | 16.1 KB |
| `find file rx malformed` | 266 B (2 parts) | 2.5 KB (20 parts) |
| `find file rules reset` | 247 B (2 parts) | 2.3 KB (20 parts) |
| `find file pending` | 1.3 KB (10 parts) | 1.4 KB (82 IDs) |

### Context · 맥락 조회

`context file id` answers the questions an agent has before an edit: what does this part depend on, when does it run, what do its built-in names mean, and what will a change affect?

`context file id`는 수정하기 전에 알아야 할 것, 즉 이 부분이 무엇에 의존하는지, 언제 실행되는지, 기본 제공 이름이 무슨 뜻인지, 바꾸면 어디에 영향이 가는지를 한 번에 보여 준다.

```console
$ ./zera context crc16.zr step.feedback
{"id":"step.feedback","type":"u16","instruction":["xor","shifted","poly"],"uses":[{"id":"step.shifted","type":"u16","instruction":["shr","acc",1]},{"id":"step.poly","type":"u16","instruction":["u16",40961]}],"usedBy":["step.result"],"affects":["main.result","analyzer.zr:rules.crc.when"],"terms":{"shr":"shift right by a constant 0 to 15 bits, filling with 0","acc":"value carried between iterations; readable only in the body of fold or repeat"}}
```

- The part itself is printed as `get` prints it.<br>
  해당 부분은 `get`과 같은 형식으로 출력한다.
- `uses` holds the definition of each part it refers to directly. Built-in names such as `acc`, `b0` and `slot` have no definition and are explained in `terms` instead. `crcOk` is the exception. The `checksum` graph decides its value, so `uses` lists `checksum`.<br>
  `uses`에는 직접 참조하는 부분의 정의를 담는다. `acc`, `b0`, `slot` 같은 기본 제공 이름은 정의가 없으므로 `terms`에서 설명한다. `crcOk`만 예외다. `checksum` 그래프가 값을 정하므로 `uses`에 `checksum`을 넣는다.
- `usedBy` holds only IDs, which keeps the output small when many parts refer to one. An assignment counts as a use, so `state.pending` lists `rules.request.set.state.pending`.<br>
  `usedBy`에는 ID만 담아, 참조하는 곳이 많아도 출력이 커지지 않게 한다. 값을 쓰는 곳도 포함하므로 `state.pending`을 조회하면 `rules.request.set.state.pending`이 나온다.
- A `fold` or `repeat` uses the `result` node of its body block, so `main.result` lists `update.result`. A rule that updates a table and a `rows` report field both use that table.<br>
  `fold`와 `repeat`은 본문 블록의 `result` 노드를 사용한다. 그래서 `main.result`를 조회하면 `update.result`가 나온다. 표를 갱신하는 규칙과 `rows`로 출력하는 보고서 필드는 그 표를 사용하는 것으로 본다.
- A `reset` counts as a use of every state value, listed as `rules.gap.then`. A table update's `key` counts as a use of every key column.<br>
  `reset`은 모든 state 값을 사용하는 것으로 보고 `rules.gap.then`처럼 표시한다. 표를 갱신하는 `key`는 그 표의 모든 키 열을 사용하는 것으로 본다.
- For a rule, block, table or section, references inside it are left out. Only links across its boundary are listed.<br>
  규칙, 블록, 표, 섹션을 조회하면 내부에서 서로 참조하는 것은 빼고 바깥과 이어진 참조만 보여 준다.

The fields below appear only when they have content.

아래 필드는 담을 내용이 있을 때만 출력한다.

| Field / 필드 | Content / 내용 |
|---|---|
| `before` | For a rule or a part of one: the rules that check the same event first, in order, each with its ID, `on`, `when` and, if present, `then`. `frame` overlaps `tx` and `rx`. A `continue` rule does not end the event but still runs first, so it is included<br>규칙이나 규칙의 일부를 조회할 때, 같은 이벤트를 먼저 검사하는 규칙들. 순서대로 ID, `on`, `when`과 `then`(있을 때만)을 담는다. `frame`은 `tx`, `rx`와 겹치는 것으로 본다. `continue` 규칙은 이벤트를 끝내지 않지만 먼저 실행되므로 포함한다 |
| `after` | IDs of the rules that check the same event later<br>같은 이벤트를 나중에 검사하는 규칙의 ID |
| `indirect` | Definitions reached by following the nodes in `uses` and the conditions in `before`, except those already in `uses`. Following stops at state, totals and tables<br>`uses`의 노드와 `before`의 조건을 따라가면 나오는 정의 중 `uses`에 없는 것. state, totals, 표에서 멈춘다 |
| `setBy` | Added to each state value that the part or a followed node reads: IDs of the rule parts that change it, including the `then` of a `reset` rule. The queried rule itself is left out, and a value that is only written gets no `setBy`<br>조회한 부분이나 따라간 노드가 읽는 state 값에 붙인다. 규칙 안에서 그 값을 바꾸는 부분의 ID이며 `reset` 규칙의 `then`도 포함한다. 조회한 규칙 자신은 빼고, 쓰기만 하는 값에는 붙이지 않는다 |
| `affects` | IDs in rules and report fields reached from `usedBy`, except those already in `usedBy`. Following goes through nodes, and through a total or table value to whatever reads it. The names passed on the way are not listed. Following stops at state, and at a rule's `when` or a table update's `key`, which are listed<br>`usedBy`에서 이어서 따라가면 닿는 규칙과 보고서 필드의 ID 중 `usedBy`에 없는 것. 노드를 지나고, total이나 표의 값을 바꾸는 식에 닿으면 그 값을 읽는 곳까지 따라간다. 지나온 노드, total, 표는 적지 않는다. state에서 멈추며, 규칙의 `when`이나 표를 갱신하는 `key`에 닿으면 그 ID를 적고 멈춘다 |
| `terms` | One line for each built-in name, event kind and action in the output, and for operators whose name does not make the meaning clear. Obvious ones such as `add` are left out<br>출력에 나온 기본 제공 이름, 이벤트 종류, 동작과 이름만으로 뜻을 알기 어려운 연산자를 한 줄씩 설명한다. `add`처럼 분명한 것은 뺀다 |
| `unread` | For a graph program: `.zr` files that could not be read or did not pass the check, and directories that could not be listed, with `.` for the directory of the queried file. References from them may be missing<br>그래프 프로그램을 조회할 때, 읽지 못했거나 검사를 통과하지 못한 `.zr` 파일과 목록을 읽지 못한 디렉터리. 조회한 파일의 디렉터리는 `.`으로 적는다. 여기에서 참조하는 부분은 결과에서 빠졌을 수 있다 |

**Examples · 예시**

These are the results for [analyzer.zr](../analyzer.zr), with line breaks added for reading. For `rules.request`, `before` shows that a request is counted only after five earlier rules let it through.

[analyzer.zr](../analyzer.zr)을 조회한 결과이며, 읽기 쉽게 줄을 나눴다. `rules.request`의 `before`를 보면 앞의 규칙 다섯 개를 지나온 요청만 집계된다는 것을 알 수 있다.

```json
{
  "id": "rules.request",
  "value": {"on": "tx", "when": true, "set": {"requests": ["add", "requests", 1], "state.pending": 1, "state.sent": "time", "state.slot": "slot", "state.unit": "b0", "state.fn": "b1", "state.expected": ["mul", "count", 2]}},
  "uses": [
    {"id": "totals.requests"},
    {"id": "state.pending"},
    {"id": "state.sent"},
    {"id": "state.slot"},
    {"id": "state.unit"},
    {"id": "state.fn"},
    {"id": "state.expected"},
    {"id": "nodes.count", "type": "u64", "instruction": ["add", ["mul", "b4", 256], "b5"]}
  ],
  "indirect": [
    {"id": "checksum", "value": "crc16.zr"},
    {"id": "nodes.supported", "type": "bool", "instruction": ["or", ["eq", "b1", 3], ["eq", "b1", 4]]},
    {"id": "nodes.validRequest", "type": "bool", "instruction": ["and", ["eq", "length", 8], ["ge", "count", 1], ["ge", 125, "count"]]}
  ],
  "before": [
    {"id": "rules.clear", "on": "tx", "when": true, "then": "continue"},
    {"id": "rules.invalid", "on": "frame", "when": "invalid"},
    {"id": "rules.crc", "on": "frame", "when": ["not", "crcOk"], "then": "diagnose"},
    {"id": "rules.unsupported", "on": "tx", "when": ["not", "supported"]},
    {"id": "rules.badRequest", "on": "tx", "when": ["not", "validRequest"]}
  ],
  "usedBy": [],
  "terms": {
    "tx": "request frame sent, even if invalid",
    "time": "ms since boot; 0 if the line has no time",
    "slot": "slot number; 0 if the line has none",
    "bN": "frame byte N, b0 to b255; 0 past the last byte read",
    "length": "frame length in bytes from len=, CRC included; 0 if the line has none",
    "continue": "go on to later rules",
    "frame": "tx or rx",
    "invalid": "true in tx or rx if length is outside 4 to 256 or the frame bytes do not match it; false in other events",
    "crcOk": "true in tx or rx if the checksum graph returns 0 for the whole frame; false if invalid and in other events",
    "diagnose": "end the event and write line, channel, slot and direction to stderr as a CRC error"
  }
}
```

`nodes.count` reaches `rules.badRequest` through `nodes.validRequest`, so that rule appears in `affects`:

`nodes.count`는 `nodes.validRequest`를 거쳐 `rules.badRequest`에 쓰이므로 이 규칙이 `affects`에 나온다.

```json
{
  "id": "nodes.count",
  "type": "u64",
  "instruction": ["add", ["mul", "b4", 256], "b5"],
  "uses": [],
  "usedBy": ["nodes.validRequest", "rules.request.set.state.expected"],
  "affects": ["rules.badRequest.when"],
  "terms": {"bN": "frame byte N, b0 to b255; 0 past the last byte read"}
}
```

A change can also reach the report through a total. For `nodes.elapsed`, `affects` lists `report.averageMs` and `report.maxMs`, because `rules.response` uses it to update `total` and `maximum`.

수정의 영향은 total을 거쳐 보고서까지 갈 수 있다. `nodes.elapsed`는 `rules.response`에서 `total`과 `maximum`을 계산하는 데 쓰이므로 `affects`에 `report.averageMs`와 `report.maxMs`가 나온다.

`nodes.validResponse` reads `state.expected`, so `setBy` lists what changes it:

`nodes.validResponse`는 `state.expected`를 읽으므로 이 값을 바꾸는 곳이 `setBy`에 나온다.

```json
{
  "id": "nodes.validResponse",
  "type": "bool",
  "instruction": ["and", ["eq", "b2", "state.expected"], ["eq", "length", ["add", "state.expected", 5]]],
  "uses": [
    {"id": "state.expected", "setBy": ["rules.gap.then", "rules.broken.then", "rules.request.set.state.expected"]}
  ],
  "usedBy": ["rules.badResponse.when"],
  "terms": {
    "bN": "frame byte N, b0 to b255; 0 past the last byte read",
    "length": "frame length in bytes from len=, CRC included; 0 if the line has none"
  }
}
```

**Vocabulary · 용어**

`terms` and `help` print the English text below without the backticks. The source of the text is [help.mts](../help.mts).

`terms`와 `help`는 아래 영문 설명에서 backtick을 빼고 보여 준다. 설명의 원본은 [help.mts](../help.mts)에 있다.

These tables cover stream programs only. Names in graph programs, such as `acc`, `byte` and `fold`, are described under [Graph execution](#graph-execution--첫-실행-모델). `help` covers both.

아래 표는 스트림 프로그램의 용어만 다룬다. `acc`, `byte`, `fold` 같은 그래프 프로그램의 용어는 [Graph execution](#graph-execution--첫-실행-모델) 절에 있다. `help`는 둘 다 다룬다.

| Event / 이벤트 | Meaning / 뜻 |
|---|---|
| `gap` | the log lost records; the line names no channel<br>로그 기록이 누락됨. 이 줄에는 채널이 없다 |
| `poll` | POLL line for one slot; it has no time<br>슬롯 하나에 대한 POLL 줄. 시각이 없다 |
| `broken` | line that starts with `watch ` but cannot be read as another event; values that could not be read are 0 or null. A `watch: dropped=` line without a valid number is ignored instead<br>`watch `로 시작하지만 다른 이벤트로 읽을 수 없는 줄. 읽지 못한 값은 0 또는 null이다. `watch: dropped=` 뒤의 숫자를 읽지 못한 줄은 `broken`이 아니라 무시한다 |
| `silence` | RX line with `len=0` and `(무응답)`: the slot did not respond<br>`len=0`과 `(무응답)`이 찍힌 RX 줄. 해당 슬롯에서 응답이 없었다는 뜻이다 |
| `tx` | request frame sent, even if `invalid`<br>보낸 요청 프레임. `invalid`인 프레임도 포함한다 |
| `rx` | response frame received, even if `invalid`<br>받은 응답 프레임. `invalid`인 프레임도 포함한다 |
| `frame` | `tx` or `rx`<br>`tx` 또는 `rx` |

| Event value / 이벤트 값 | Meaning / 뜻 |
|---|---|
| `time` | ms since boot; 0 if the line has no time<br>부팅 후 경과 시간(ms). 줄에 시각이 없으면 0 |
| `slot` | slot number; 0 if the line has none<br>슬롯 번호. 줄에 없으면 0 |
| `length` | frame length in bytes from `len=`, CRC included; 0 if the line has none<br>`len=`에 적힌 프레임 길이(바이트). CRC를 포함하며 줄에 없으면 0 |
| `lost` | number of records lost in a `gap`; 0 in other events<br>`gap`에서 누락된 기록 수. 다른 이벤트에서는 0 |
| `invalid` | true in `tx` or `rx` if `length` is outside 4 to 256 or the frame bytes do not match it; false in other events<br>`tx`, `rx`에서 `length`가 4~256을 벗어나거나 프레임 바이트가 `length`와 맞지 않으면 참. 다른 이벤트에서는 거짓 |
| `crcOk` | true in `tx` or `rx` if the `checksum` graph returns 0 for the whole frame; false if `invalid` and in other events<br>`tx`, `rx`에서 프레임 전체를 `checksum` 그래프로 계산한 값이 0이면 참. `invalid`이거나 다른 이벤트이면 거짓 |
| `channel` | channel digits as text; null if the line has none; usable only as a table key<br>채널 번호를 적힌 그대로 담은 문자열. 줄에 없으면 null. 표의 키로만 쓸 수 있다 |
| `bN` | frame byte N, `b0` to `b255`; 0 past the last byte read<br>프레임의 N번 바이트(`b0`~`b255`). 마지막으로 읽은 바이트 뒤는 0 |

| Action / 동작 | Meaning / 뜻 |
|---|---|
| `stop` | end the event; the default without `then`<br>이벤트 처리를 끝낸다. `then`이 없을 때의 기본 동작이다 |
| `continue` | go on to later rules<br>뒤 규칙도 계속 검사한다 |
| `reset` | end the event and set the channel's state to 0, or every channel's if the line has no channel<br>이벤트 처리를 끝내고 해당 채널의 state를 0으로 만든다. 줄에 채널이 없으면 모든 채널의 state를 0으로 만든다 |
| `diagnose` | end the event and write line, channel, slot and direction to stderr as a CRC error<br>이벤트 처리를 끝내고 CRC 오류로 줄 번호, 채널, 슬롯, 방향을 stderr에 쓴다 |

| Operator / 연산자 | Meaning / 뜻 |
|---|---|
| `sub` | u64 subtraction; a result below 0 wraps to a large value<br>u64 뺄셈. 결과가 0보다 작아지면 큰 값이 된다 |
| `band` | bitwise AND<br>비트 단위 AND |
| `ratio` | in a report: the first value divided by the second, with decimals; null if the second is 0<br>보고서에서 첫 값을 둘째 값으로 나눈 값(소수 포함). 둘째 값이 0이면 null |
| `when` | in a report: the second value; null if the first is 0<br>보고서에서 둘째 값. 첫 값이 0이면 null |
| `rows` | in a report: an array with one object per table row<br>보고서에서 표의 행마다 객체 하나를 담은 배열 |

**References between files · 파일 간 참조**

- A part in another file is written as `file:ID`, such as `crc16.zr:main.result`.<br>
  다른 파일의 부분은 `crc16.zr:main.result`처럼 `파일:ID`로 표시한다.
- A part that reads `crcOk` uses `checksum`, and `checksum` uses `main.result` of its graph.<br>
  `crcOk`를 읽는 부분은 `checksum`을 사용하는 것으로 보고, `checksum`은 그 그래프의 `main.result`를 사용하는 것으로 본다.
- For the other direction, `context` looks in the same directory for `.zr` files whose `checksum` is this file. `unread` names any file it could not read or check.<br>
  반대 방향은 같은 디렉터리의 `.zr` 파일 중 `checksum`이 이 파일인 것을 찾는다. 읽거나 검사하지 못한 파일이 있으면 `unread`에 그 이름을 적는다.
- If the queried path is a symbolic link, `context` also looks in the directory of the real file. Names are relative to the directory of the queried path, and a file reached by two names is listed once.<br>
  symbolic link로 조회하면 실제 파일이 있는 디렉터리도 찾는다. 이름은 조회한 경로의 디렉터리를 기준으로 한 상대 경로로 쓰고, 이름이 둘인 같은 파일은 한 번만 적는다.
- If a directory cannot be listed, the query still works and `unread` names the directory.<br>
  디렉터리 목록을 읽지 못해도 조회는 계속하고 `unread`에 그 디렉터리를 적는다.
- To edit, name the file and use an ID inside it.<br>
  수정할 때는 파일을 지정하고 그 파일 안의 ID를 쓴다.
- `indirect` stops at the file boundary, which keeps the output small. `affects` continues into the other file, because it holds only IDs and a change must show its full effect. For `step.poly` in `crc16.zr` it lists `analyzer.zr:rules.crc.when`.<br>
  `indirect`는 파일 경계에서 멈춰 출력이 커지지 않게 한다. `affects`는 다른 파일까지 따라간다. ID만 담고, 수정의 영향은 빠짐없이 보여야 하기 때문이다. `crc16.zr`의 `step.poly`를 조회하면 `analyzer.zr:rules.crc.when`이 나온다.
- In a graph program, `indirect` also stops at a loop body, and `affects` includes `main.result`, the result of the program.<br>
  그래프 프로그램에서 `indirect`는 반복 본문 블록 앞에서도 멈춘다. `affects`에는 프로그램의 결과인 `main.result`도 넣는다.

**`zera help [name...]`**

- Without a name it lists the commands and every name it can explain. With a name it prints each meaning, because a name such as `when` can have more than one.<br>
  이름 없이 실행하면 명령 사용법과 설명할 수 있는 이름을 모두 출력한다. 이름을 주면 그 뜻을 출력한다. `when`처럼 뜻이 여러 개인 이름은 모두 보여 준다.
- Several names can be given at once. The name of a kind, such as `"rule field"`, explains everything in it.<br>
  이름을 여러 개 줄 수 있다. `"rule field"`처럼 묶음 이름을 주면 그 안의 설명을 모두 출력한다.
- It covers how to write each part of a program (rules, tables, reports and nodes), how to write a list of changes, and the whole vocabulary of stream and graph programs.<br>
  프로그램의 각 부분(규칙, 표, 보고서, 노드)과 변경 목록을 쓰는 형식, 스트림과 그래프 프로그램의 전체 용어를 다룬다.
- `terms`, `help` and the compiler share the tables in `help.mts`. The compiler rejects a name that has no explanation there.<br>
  `terms`, `help`, 컴파일러는 `help.mts`의 표를 함께 쓴다. 표에 설명이 없는 이름은 컴파일러가 받지 않는다.

**Size and limits · 크기와 한계**

`rules.request` prints 1.7 KB and `rules.response` 2.7 KB, compared with 471 B and 382 B when `context` had only `uses` and `usedBy`. The median over the 52 parts of `state`, `totals`, `nodes`, `rules` and `report` is 204 B. All of `analyzer.zr` is 3.2 KB, so for a small program the gain over reading the whole file is small. Stage 3 measures the effect on a larger one.

`rules.request`는 1.7 KB, `rules.response`는 2.7 KB를 출력한다. `uses`와 `usedBy`만 있을 때는 각각 471 B, 382 B였다. `state`, `totals`, `nodes`, `rules`, `report`에 있는 52개 부분의 중앙값은 204 B다. `analyzer.zr` 전체가 3.2 KB이므로 작은 프로그램에서는 파일을 통째로 읽는 것과 차이가 작다. 큰 프로그램에서의 효과는 3단계에서 확인한다.

**Rules for later work · 이후 작업에 적용할 규칙**

- Every part a new feature adds has an ID that `get` and `edit` accept.<br>
  새 기능이 추가하는 모든 부분은 `get`과 `edit`에서 쓸 수 있는 ID를 가진다.
- Every reference a new feature adds appears in `uses` and `usedBy`, with a test.<br>
  새 기능이 추가하는 모든 참조는 `uses`와 `usedBy`에 나와야 하며 테스트로 확인한다.
- When a change needs information that `context` does not show, improve the query before asking agents to read the whole file.<br>
  수정에 필요한 정보가 `context`에 나오지 않으면, 에이전트가 파일 전체를 읽게 하기 전에 조회 기능을 먼저 개선한다.
- Every new built-in name has an explanation in `help.mts`. The compiler rejects a name without one.<br>
  새 기본 제공 이름은 `help.mts`에 설명을 쓴다. 설명이 없는 이름은 컴파일러가 받지 않는다.

**Not covered yet · 아직 정하지 않은 것**

- A description field that states the intent of each part. Names and `terms` were enough for the three stage 2 changes. Stage 3 will show whether that holds for a larger program.<br>
  부분마다 의도를 적는 설명 필드. 2단계의 수정 3건에는 이름과 `terms`만으로 충분했다. 큰 프로그램에서도 그런지는 3단계에서 확인한다.

### Edit commands · 수정 명령

`set` replaces one existing part. Most real changes touch several parts at once, and each step alone is invalid. A new node is rejected as unused until something refers to it. `edit` therefore applies a list of changes and checks the program once at the end.

`set`은 기존 부분 하나를 바꾼다. 실제 수정은 대개 여러 곳을 함께 바꿔야 하고, 한 곳만 바꾼 상태는 검사를 통과하지 못한다. 예를 들어 새 노드는 다른 곳에서 참조하기 전까지 미사용 노드로 거부된다. 그래서 `edit`은 변경 목록을 모두 적용한 뒤 한 번만 검사한다.

| Command / 명령 | Effect / 동작 |
|---|---|
| `get file` | List the IDs in each section<br>섹션별 ID 목록 출력 |
| `get file id` | Print one part or a whole section<br>한 부분 또는 섹션 전체 출력 |
| `find file word...` | Print the parts that match every word<br>모든 단어가 맞는 부분을 출력 |
| `context file id` | Print one part with what it uses, what uses it, when it runs and what its names mean<br>한 부분과 그것이 참조하는 것, 그것을 참조하는 곳, 실행 순서, 이름의 뜻을 출력 |
| `set file id value` | Replace one existing part<br>기존 부분 하나를 교체 |
| `edit file changes` | Apply several changes together. `-` reads them from stdin<br>여러 변경을 함께 적용. `-`이면 stdin에서 읽음 |
| `help [name...]` | List every name, or explain one or more names or kinds<br>이름 목록을 출력하거나 이름·묶음을 하나 이상 설명 |

This `edit` adds the function code statistics from the previous section:

앞 절의 function code별 통계를 추가하는 `edit`은 다음과 같다.

```json
[
  ["add", "tables.functions", {"keys": {"code": "u64"}, "values": ["requests", "responses", "timeouts", "total"], "limit": 256}],
  ["add", "rules.timeout.set.functions", {"key": ["state.fn"], "set": {"timeouts": ["add", "functions.timeouts", 1]}}],
  ["add", "rules.request.set.functions", {"key": ["b1"], "set": {"requests": ["add", "functions.requests", 1]}}],
  ["add", "rules.response.set.functions", {"key": ["state.fn"], "set": {"responses": ["add", "functions.responses", 1], "total": ["add", "functions.total", "elapsed"]}}],
  ["add", "report.byFunction", ["rows", "functions", {"code": "functions.code", "requests": "functions.requests", "timeouts": "functions.timeouts", "averageMs": ["ratio", "functions.total", "functions.responses"]}]]
]
```

**Named rules · 규칙 이름**

- Rules are an ordered object of named rules. An index would point to a different rule after an insertion, while a name stays the same. Errors use the name too.<br>
  규칙은 이름을 붙여 순서가 있는 객체로 쓴다. 번호로 가리키면 중간에 규칙을 넣을 때 다른 규칙을 가리키게 되지만 이름은 그대로다. 오류 메시지에도 이름을 쓴다.
- A rule has `on` (event kind), `when` (predicate), `set` (updates) and an optional `then` (action).<br>
  규칙은 `on`(이벤트 종류), `when`(조건), `set`(변경할 값)과 선택 항목 `then`(동작)으로 쓴다.
- An array of rules is rejected.<br>
  배열로 쓴 규칙은 받지 않는다.

```json
{
  "rules": {
    "clear": {"on": "tx", "when": true, "set": {"state.pending": 0}, "then": "continue"},
    "stray": {"on": "rx", "when": ["not", "matches"], "set": {"unmatched": ["add", "unmatched", 1]}}
  }
}
```

**IDs · ID**

- An ID is the path of keys in the file, such as `nodes.paired`, `rules.request.when`, `tables.functions.limit` or `report.byFunction.code`. In a graph program it is a block (`step`) or a node (`step.poly`).<br>
  ID는 파일 안의 키를 차례로 이은 경로다. 예를 들면 `nodes.paired`, `rules.request.when`, `tables.functions.limit`, `report.byFunction.code`다. 그래프 프로그램에서는 블록(`step`)이나 노드(`step.poly`)를 가리킨다.
- `rules.request.set.state.pending` is the update to `state.pending`. `rules.request.set.functions.set.requests` is one column of a table update.<br>
  `rules.request.set.state.pending`은 `state.pending`을 바꾸는 식이다. `rules.request.set.functions.set.requests`는 표 갱신에서 열 하나를 가리킨다.
- `state.sent`, `totals.requests` and `tables.functions.values.total` name entries in lists. They can be added or removed but have no value.<br>
  `state.sent`, `totals.requests`, `tables.functions.values.total`은 목록에 있는 이름이다. 추가하거나 삭제할 수 있지만 값은 없다.
- An expression is replaced as a whole. Name a part as a node to edit it separately.<br>
  식은 통째로 바꾼다. 식의 일부만 따로 고치려면 그 부분을 노드로 만든다.

**Changes · 변경**

- `["set", id, value]` replaces a part that exists. `["add", id, value]` creates one that does not. `["remove", id]` deletes one. List names use `["add", id]`.<br>
  `["set", id, 값]`은 있는 부분을 바꾸고 `["add", id, 값]`은 없는 부분을 만든다. `["remove", id]`는 삭제한다. 목록의 이름은 `["add", id]`로 추가한다.
- `add` puts the part at the end of its section. A fourth value names the sibling to insert before, because the first matching rule wins: `["add", "rules.slow", {...}, "request"]`.<br>
  `add`는 해당 섹션의 맨 끝에 넣는다. 규칙은 먼저 맞는 것이 실행되므로 순서가 중요하다. 네 번째 값에 이름을 쓰면 그 항목 앞에 넣는다. 예: `["add", "rules.slow", {...}, "request"]`.
- The first table creates the `tables` section and removing the last one deletes it.<br>
  첫 표를 추가하면 `tables` 섹션이 생기고 마지막 표를 삭제하면 섹션도 없어진다.
- Changes apply in order. The file is replaced only if all of them apply and the result passes every check. Otherwise it stays unchanged and the exit code is 2.<br>
  변경은 적은 순서대로 적용한다. 모두 적용되고 결과가 검사를 통과해야 파일을 교체한다. 하나라도 실패하면 파일은 그대로이고 종료 코드는 2다.
- A change that cannot be applied is reported by position and ID, such as `edit[2]: rules.request already exists`. A failed check names the part of the program.<br>
  적용할 수 없는 변경은 `edit[2]: rules.request already exists`처럼 순서와 ID로 알린다. 검사에서 실패하면 프로그램에서 문제가 있는 부분을 알린다.
- Lines for parts that did not change stay the same, except for a trailing comma where a neighbor was added or removed.<br>
  바꾸지 않은 부분의 줄은 그대로 둔다. 바로 뒤 항목을 추가하거나 삭제해서 줄 끝의 쉼표가 바뀌는 경우는 예외다.

**Edits at the same time · 동시 수정**

- `set` and `edit` hold `FILE.lock` while they work. If another command holds it, they try again for up to 10 seconds. The program is read after the lock is taken, so a change applies to the latest version.<br>
  `set`과 `edit`은 작업하는 동안 `FILE.lock`을 잡는다. 다른 명령이 잡고 있으면 최대 10초 동안 다시 시도한다. 잠근 뒤에 프로그램을 읽으므로 최신 내용에 수정이 적용된다.
- After 10 seconds the command fails with exit code 2 and names the lock file. A lock file is never deleted automatically. If no other `zera` command is saving, it was left by a command that was stopped, and you can delete it.<br>
  10초가 지나면 종료 코드 2로 실패하고 잠금 파일의 경로를 알린다. 잠금 파일을 자동으로 지우지는 않는다. 저장 중인 `zera` 명령이 없다면 중간에 끊긴 명령이 남긴 것이므로 지워도 된다.
- If two commands `set` the same ID, the later one wins, and the earlier one gets no warning.<br>
  두 명령이 같은 ID를 `set`하면 나중 것이 이긴다. 먼저 저장한 쪽에는 알리지 않는다.
- Before commands waited, one run of 20 `edit` commands started together saved 9 changes, and the other 11 failed because of the lock. The number varies between runs. No saved change was lost.<br>
  기다리는 기능을 넣기 전에는 `edit` 20개를 동시에 한 번 실행했을 때 9개만 저장되고 11개는 잠금 때문에 실패했다. 이 수는 실행할 때마다 다르다. 저장된 수정이 사라지지는 않았다.

**Not covered yet · 아직 정하지 않은 것**

- Renaming a part together with every reference to it.<br>
  이름을 바꾸면서 참조하는 곳까지 함께 고치는 명령.
- Merging two versions of a program by ID. See [One program, one file](#one-program-one-file--프로그램-하나는-파일-하나).<br>
  한 프로그램의 두 버전을 ID 단위로 병합하는 명령. [프로그램 하나는 파일 하나](#one-program-one-file--프로그램-하나는-파일-하나) 절에 방향을 적었다.

### Graph execution · 첫 실행 모델

A JSON object maps block names to sets of named instructions. Refer to nodes as `block.name` externally or by local name within a block. Declaration order is arbitrary. Each block returns an unsigned 16-bit integer through `result`.

프로그램은 JSON 객체다. 각 블록은 노드 이름을 명령 배열에 대응시킨다. 노드 ID는 `블록.이름`이며 같은 블록 안에서는 이름만 참조한다. 선언 순서는 자유롭다. 모든 블록은 `result` 노드로 부호 없는 16비트 정수(`u16`)를 반환한다.

| Instruction / 명령 | Operation / 동작 |
|---|---|
| `u16 n` | Unsigned integer constant from 0 to 65535<br>0~65535 범위의 정수 상수 |
| `xor x y`, `shr x n` | Bitwise XOR or logical right shift by 0 to 15 bits<br>두 u16의 XOR, 또는 u16을 0~15비트 오른쪽으로 이동 |
| `lsb x` | True when the low bit is set<br>u16의 최하위 비트가 1이면 참(`bool`) |
| `select condition x y` | Evaluate only the selected u16 operand<br>bool 조건에 따라 선택한 u16 노드만 평가 |
| `fold input seed body` | Pass the accumulator and each byte of the main input to the body as u16 values<br>main의 바이트 배열(`bytes`)을 순회하며 body에 누적값 acc와 현재 byte를 u16으로 전달 |
| `repeat n seed body` | Run the body 0 to 65535 times with the current accumulator<br>body에 누적값 acc를 전달해 0~65535회 반복 |

Both loops start with the seed and pass each result to the next iteration. Zero iterations return the seed. A loop body can have only one caller.

두 반복 모두 seed 노드의 값에서 시작해 각 회차의 반환값을 다음 acc로 쓴다. 반복 횟수가 0이면 seed를 반환한다. 반복 본문 블록은 한 곳에서만 참조할 수 있다.

The CLI checks the entire graph for type errors, invalid references, cycles and unused nodes. Incremental checks are planned. `get` prints a node's type and instruction. `set` and `edit` replace the file only after validating the result. Validation errors produce JSON on stderr and exit code 2.

현재 CLI는 실행과 수정 전에 전체 그래프의 타입, 참조, 순환, 미사용 노드를 검사한다. 변경 범위만 검사하는 최적화는 후속 작업이다. `get`으로 노드를 조회하면 타입과 명령을 출력한다. `set`과 `edit`은 수정한 결과가 검사를 통과해야 파일을 교체한다. 실패 시 stderr에 JSON 오류를 출력하고 종료 코드 2를 반환한다.

```sh
./zera run crc16.zr 010300000002
./zera get crc16.zr step.poly
cp crc16.zr demo.zr
./zera set demo.zr main.seed '["u16",0]'
./zera run demo.zr ''
```

The first command returns `0x0BC4`. The first request in the [sample](../examples/sample.log) ends in `C4 0B`, low byte first. The copy with a zero seed returns `0x0000` for empty input.

첫 실행의 기대값은 `0x0BC4`다. [합성 로그](../examples/sample.log) 첫 요청의 마지막 두 바이트는 하위 바이트부터 `C4 0B`다. 초기값을 0으로 바꾼 사본에 빈 입력을 주면 `0x0000`이 나온다.

## Initial experiment and evaluation · 사전 실험과 평가 기준

For an RS-485 frame, a human defines a rule that a failed CRC must prevent dispatch. The experiment asks whether the checker can find a bypass and whether an agent can repair it from the diagnostic.

RS-485로 수신하는 장비 프로토콜의 프레임 처리를 예로 든다. 사람이 “CRC가 틀린 프레임은 요청 처리 단계에 들어갈 수 없다”는 조건을 정한다. 에이전트가 CRC 확인을 건너뛰는 상태 전이를 추가했을 때 검사기가 그 경로를 찾아내고, 에이전트가 진단을 읽고 수정할 수 있는지 본다.

Give the same agent the same change in two settings. In one, edit C and tests from a natural-language requirement. In the other, use a small specification and checker. Compare missed errors, revisions and time to verification on independently prepared inputs. Use the results to decide how much the language should cover.

같은 에이전트에 같은 변경을 맡겨 두 방식을 비교한다. 한쪽은 자연어 요구사항으로 C 코드와 테스트를 수정하고, 다른 쪽은 작은 명세 언어와 검사기를 사용한다. 두 결과에 사람이 따로 준비한 정상·오류 입력을 적용해 놓친 오류, 수정 횟수, 검증이 끝날 때까지 걸린 시간을 기록한다. 이 결과를 보고 새 언어가 맡을 범위를 정한다. 문법, 코드 생성 대상, 전용 런타임 도입 여부는 열어 둔다.
