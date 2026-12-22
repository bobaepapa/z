# Z: A language experiment for AI agents · AI 에이전트를 위한 프로그래밍 언어 실험

[Alpha status, Claude Code verification and roadmap · 진행 상황, Claude Code 검증과 개발 계획](docs/progress.md)

Z explores how AI agents can write and change programs by editing a typed graph. We measure both the cost of making a change and the performance of the resulting program. [Design goals](docs/design.md)

작성자와 수정자가 AI 에이전트인 프로그래밍 언어를 개발한다. 에이전트의 작업 비용과 생성된 프로그램의 실행 성능을 기준으로 설계한다. [취지와 설계 목표](docs/design.md)

**Our first goal is to make Z a practical replacement for existing languages in systems programming and backend development.** We’re starting with a command-line log analyzer and plan to extend it into a service that monitors traffic in real time.

**1차 목표는 시스템 프로그래밍과 백엔드 개발에서 기존 언어를 Z로 대체할 수 있게 하는 것이다.** 먼저 CLI 로그 분석기를 만들고, 이를 실시간 통신 모니터링 서비스로 확장할 계획이다.

## Run your first Z program · 첫 Z 프로그램

Run the [CRC16 graph](crc16.z) from the repository root with Node.js 26.

Node.js 26에서 저장소 루트의 CLI로 [CRC16 그래프](crc16.z)를 실행한다.

```sh
./z check crc16.z
./z get crc16.z step.poly
./z run crc16.z 010300000002
```

The last command prints `0x0BC4`. See the [graph format and editing examples](docs/design.md#z-v01).

마지막 명령은 `0x0BC4`를 출력한다. [그래프 형식과 수정 방법](docs/design.md#z-v01)

## Build a native executable · 네이티브 빌드

Native builds and the full test suite require Node.js 26, clang with LLVM IR support, and the host C headers and linker.

빌드와 전체 테스트에는 Node.js 26, LLVM IR을 읽을 수 있는 clang, 호스트용 C 헤더와 링커가 필요하다.

```sh
./z build crc16.z -o crc16
./crc16 010300000002
```

The binary prints `0x0BC4` and runs on the host platform without Node.js or the source graph. Pass a sequence of hexadecimal byte pairs or an empty string. Invalid input returns exit code 2.

실행 결과는 `0x0BC4`다. 생성한 파일은 빌드한 환경의 CPU와 OS를 대상으로 하며 실행할 때 Node.js나 원본 그래프가 필요 없다. 입력은 16진수 두 자리씩 이어 쓴 바이트열이다. 빈 문자열도 허용하며 잘못된 입력은 종료 코드 2를 반환한다.

## Analyze a Modbus RTU capture · Z v0.1 · 통신 로그 분석기

[analyzer.z](analyzer.z) matches Modbus RTU read requests to responses and reports errors and latency. All 24 tests and both native examples passed with Node.js 26.13.1 on macOS ARM64 (clang 23) and [Ubuntu 24.04](https://github.com/bobaepapa/z/actions/runs/51044547134) (clang 18).

[analyzer.z](analyzer.z)는 Modbus RTU 읽기 요청과 응답을 짝짓고 오류와 지연 시간을 집계한다. macOS ARM64(clang 23)와 [Ubuntu 24.04](https://github.com/bobaepapa/z/actions/runs/51044547134)(clang 18)에서 Node.js 26.13.1로 테스트 24개와 네이티브 예제 두 개를 실행해 모두 통과했다.

```sh
./z run analyzer.z examples/sample.log
./z build analyzer.z -o analyzer
./analyzer examples/sample.log
```

For stream programs, `run` builds a temporary executable. Use the prebuilt binary for repeated runs. The sample yields two valid responses, one timeout and a mean latency of 40 ms. The diagnostic on stderr is `line 8: CRC CH1/slot1 RX`.

스트림 프로그램의 `run`은 임시로 빌드해 실행한다. 반복 측정에는 미리 빌드한 `./analyzer`를 쓴다. 합성 로그에서 정상 응답 2건, 무응답 1건, 평균 지연 40 ms가 나오며 stderr에 `line 8: CRC CH1/slot1 RX`가 찍힌다.

Run the TypeScript reference, the variant that uses Z for CRC only, and the full test suite.

다음 명령으로 TypeScript 기준 구현과 CRC만 Z로 계산하는 버전을 실행하고 전체 테스트를 돌릴 수 있다.

```sh
node analyze.mts examples/sample.log
./z analyze crc16.z examples/sample.log
node --test test.mjs analyze.test.mjs z.test.mjs
```

All three implementations accept a frame when the CRC over the entire frame, including its checksum, is zero. [Acceptance criteria and measurements](docs/analyzer.md)

세 구현은 CRC가 포함된 프레임 전체를 계산해 결과가 0이면 통과로 판정한다. [분석기 동작 조건과 측정 결과](docs/analyzer.md)

## Check state transitions · 사전 실험 · 상태 전이 검사기

This early experiment stores agent-editable transitions and human-defined rules in separate JSON files. The checker tests whether a forbidden state is reachable for a given input.

이 실험은 에이전트가 바꾸는 상태 전이와 사람이 정한 동작 조건을 별도 JSON 파일에 둔다. 검사기는 지정한 입력에서 금지 상태까지 도달할 수 있는지 확인한다.

Run from the repository root with Node.js 26.

Node.js 26에서 저장소 루트에서 실행한다.

```sh
node check.mts examples/frame.json examples/crc-rule.json
node --test test.mjs
```

The input stays fixed for one frame. The checker explores all matching transitions from the start state. A transition without `when` accepts every input. Exit codes are 0 for success, 1 for a violation and 2 for invalid arguments or specifications.

입력은 프레임 하나를 처리하는 동안 고정된다. 시작 상태에서 현재 상태와 입력에 맞는 모든 전이를 탐색한다. 전이에 `when`이 없으면 모든 입력에서 이동할 수 있다. 종료 코드는 통과 0, 규칙 위반 1, 명세 형식이나 실행 인자 오류 2다.

Remove `"when": "crc_valid"` from the second transition to let a bad frame reach `dispatch` via `receive → check`. The checker reports the rule ID, input and JSON locations along the path. Restore the guard and rerun the same check.

예제에서 두 번째 전이의 `"when": "crc_valid"` 조건을 제거하면 CRC가 틀린 프레임도 `receive → check → dispatch`로 처리된다. 검사기는 위반한 규칙 ID, 입력값과 각 전이의 JSON 위치를 출력한다. 조건을 복원하고 같은 규칙으로 다시 검사할 수 있다.

The checker tests reachability using a supplied CRC verdict. Guaranteeing that every valid frame gets processed requires a separate rule. Generating C from this model and comparing editing costs with C remain open experiments.

검사 범위는 명세에 적힌 도달 가능성이다. CRC 계산 결과는 입력으로 주어지며, 올바른 프레임이 반드시 처리되는지는 별도의 요구사항이다. C 코드 생성과 기존 C 개발 방식과의 비용 비교는 후속 실험이다.

## License · 라이선스

Z is available under the [MIT License](LICENSE).

Z는 [MIT 라이선스](LICENSE)로 배포합니다.
