# A programming language for AI agents · AI 에이전트를 위한 프로그래밍 언어

**AI agents write and edit Zera programs.** We reconsider familiar syntax, abstractions and conventions by measuring how efficiently agents work and how well the generated programs run.

**이 언어의 작성자와 수정자는 AI 에이전트다.** 사람이 손으로 코드를 쓰고 고치기 편해야 한다는 제약을 두지 않는다. 사람이 겪는 실수를 줄이려고 도입한 문법, 추상화, 개발 관례도 다시 검토한다. 사람에게 익숙한 표현이든 낯선 표현이든, 에이전트의 작업 효율과 생성된 프로그램의 실행 성능을 기준으로 선택한다.

## Motivation · 취지

If an agent can cheaply generate a different implementation for each target, how much runtime overhead is it worth paying for a single portable implementation?

AI 에이전트가 소프트웨어를 작성하고 수정한다면 어떤 언어가 효율적일까? 사람에게는 구현을 한 번 작성해서 여러 환경에서 재사용할 수 있다는 점이 언어를 고르는 중요한 이유다. 에이전트가 타깃별 구현을 적은 비용으로 만들 수 있다면, 같은 장점에 어느 정도의 실행 비용을 지불할지도 달라진다.

A single JAR can run wherever a compatible JVM is available. Target-specific builds may reduce startup time and memory use, but each change requires checking equivalent behavior across targets. We measure the cost of taking a requirement through implementation, revision, verification and execution, independent of organizational policy and legacy code.

예를 들어 Java는 호환되는 JVM이 있는 환경에 같은 JAR를 배포할 수 있다. 타깃별 코드를 생성하면 JVM의 시작 시간과 메모리 비용을 줄일 여지가 있다. 대신 요구사항이 바뀔 때마다 타깃별 결과가 같은 동작을 하는지 확인해야 한다. 이 프로젝트에서는 회사 정책이나 기존 코드에 맞춰야 하는 사정은 제외하고, **요구사항 하나를 작성하고 변경하고 검증해서 타깃에서 실행하기까지 드는 비용**을 기준으로 언어를 설계한다.

## Goals · 목표

**Our first goal is to replace existing languages with Zera for systems programming and backend development.** We’ll evaluate systems programming with a Linux CLI that processes captured traffic, then backend development with a service that receives and analyzes traffic in real time. For each workload, we’ll compare the cost of changing the program and the resources it uses at runtime.

**1차 목표는 시스템 프로그래밍과 백엔드 개발에서 기존 언어를 Zera로 대체하는 것이다.** 시스템 프로그래밍에서는 저장된 통신 로그를 처리하는 Linux CLI로, 백엔드 개발에서는 통신 데이터를 실시간으로 받아 분석하는 서비스로 평가한다. 두 과제 모두 프로그램을 수정하는 데 드는 비용과 실행 시간, 메모리 사용량을 기존 언어로 만든 구현과 비교한다.

- **Reduce editing costs.** For implementations that meet the same criteria, measure tokens read and written, retries and time to verification for one change.<br>
  **에이전트가 프로그램을 작성하고 수정하는 비용을 줄인다.** 같은 동작 조건을 만족하는 구현끼리 비교한다. 요구사항 변경 한 건을 끝낼 때까지 에이전트가 읽고 쓴 토큰 수, 재시도 횟수, 검증까지 걸린 시간을 측정한다.
- **Make errors cheaper to fix.** Report the failed rule and location, plus a reproducing input or path when possible. Let the agent rerun the same check after editing.<br>
  **에이전트가 오류를 찾아 고치는 비용을 줄인다.** 검사기는 위반한 규칙과 위치를 알려주고, 가능하면 그 오류가 발생하는 입력이나 실행 경로도 돌려준다. 에이전트가 수정한 뒤에는 같은 조건을 다시 검사할 수 있어야 한다.
- **Reuse behavioral requirements across targets.** Define shared checks once and run them on each target. Evaluate runtime and memory on actual hardware alongside development costs.<br>
  **타깃별 구현에서 동작 조건을 재사용한다.** 공통으로 지켜야 할 동작을 한 곳에 적고 각 타깃에서 확인한다. 실행 시간과 메모리 사용량은 실제 타깃에서 측정해, 개발 과정에서 절약한 비용과 함께 평가한다.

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
- Each rule specifies an event kind, a Boolean predicate, assignments and an optional action. The first match wins unless it specifies `continue`. Expressions read values from the start of the event.<br>
  `rules`는 이벤트 종류, bool 조건, 변경할 변수와 식, 선택 동작 순으로 쓴다. 위에서부터 첫 번째로 맞는 규칙을 실행한다. `continue`가 있으면 다음 규칙도 검사한다. 모든 식은 이 이벤트의 첫 변경 전 값을 읽는다.
- `frame` matches TX and RX. `reset` clears the current channel, or all channels if none is known. `diagnose` writes the CRC error location to stderr.<br>
  `frame`은 TX와 RX에 모두 적용된다. `reset`은 해당 채널의 상태를 초기화한다. 채널을 특정할 수 없는 이벤트에서는 모든 채널을 초기화한다. `diagnose`는 CRC 오류 위치를 stderr에 쓴다.
- `report` produces JSON from totals at EOF. A zero denominator in `ratio` or a zero first argument in `when` yields null.<br>
  `report`는 파일 끝에서 전체 집계값으로 JSON을 만든다. `ratio`의 분모가 0이거나 `when`의 첫 값이 0이면 null을 출력한다.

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

The CLI checks the entire graph for type errors, invalid references, cycles and unused nodes. Incremental checks are planned. `get` prints the type and instruction. `set` replaces the file only after validating the edit. Validation errors produce JSON on stderr and exit code 2.

현재 CLI는 실행과 수정 전에 전체 그래프의 타입, 참조, 순환, 미사용 노드를 검사한다. 변경 범위만 검사하는 최적화는 후속 작업이다. `get`은 타입과 명령을 출력하고 `set`은 기존 노드 하나를 바꾼 뒤 검사를 통과하면 파일을 교체한다. 실패 시 stderr에 JSON 오류를 출력하고 종료 코드 2를 반환한다.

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
