# AI 에이전트를 위한 언어 실험

작성자와 수정자가 AI 에이전트인 프로그래밍 언어를 개발한다. 에이전트의 작업 비용과 생성된 프로그램의 실행 성능을 기준으로 설계한다. [취지와 설계 목표](docs/design.md)

## 첫 Z 프로그램

Node.js 26에서 저장소 루트의 CLI로 [CRC16 그래프](crc16.z)를 실행한다.

```sh
./z check crc16.z
./z get crc16.z step.poly
./z run crc16.z 010300000002
```

마지막 명령은 `0x0BC4`를 출력한다. [그래프 형식과 수정 방법](docs/design.md#z-v01)

## 네이티브 빌드

빌드와 전체 테스트에는 Node.js 26, LLVM IR을 읽을 수 있는 clang, 호스트용 C 헤더와 링커가 필요하다.

```sh
./z build crc16.z -o crc16
./crc16 010300000002
```

실행 결과는 `0x0BC4`다. 생성한 파일은 빌드한 환경의 CPU와 OS를 대상으로 하며 실행할 때 Node.js나 원본 그래프가 필요 없다. 입력은 16진수 두 자리씩 이어 쓴 바이트열이다. 빈 문자열도 허용하며 잘못된 입력은 종료 코드 2를 반환한다.

## Z v0.1 · 통신 로그 분석기

첫 목표는 Linux CLI에서 Modbus RTU 읽기 요청과 응답을 분석하는 것이다. Node.js 26에서 다음 명령으로 TypeScript 기준 구현을 실행한다.

```sh
node analyze.mts examples/sample.log
./z analyze crc16.z examples/sample.log
node --test test.mjs analyze.test.mjs z.test.mjs
```

`./z analyze`는 TypeScript로 로그를 읽고, 길이와 형식이 맞는 TX·RX 프레임마다 CRC 두 바이트까지 포함해 Z 그래프에 넘긴다. 그래프는 한 번만 읽으며 반환값이 0이면 CRC가 맞다. 합성 로그에서는 8번째 줄에 `line 8: CRC CH1/slot1 RX`가 출력된다.

요청과 응답을 짝짓고 통계를 계산하는 부분은 두 명령이 공유한다. 다음 작업은 이 부분을 Z로 옮겨 [합격 조건과 측정 기준](docs/analyzer.md)에 따라 비교하는 것이다.

## 사전 실험 · 상태 전이 검사기

이 실험은 에이전트가 바꾸는 상태 전이와 사람이 정한 동작 조건을 별도 JSON 파일에 둔다. 검사기는 지정한 입력에서 금지 상태까지 도달할 수 있는지 확인한다.

Node.js 26에서 저장소 루트에서 실행한다.

```sh
node check.mts examples/frame.json examples/crc-rule.json
node --test test.mjs
```

입력은 프레임 하나를 처리하는 동안 고정된다. 시작 상태에서 현재 상태와 입력에 맞는 모든 전이를 탐색한다. 전이에 `when`이 없으면 모든 입력에서 이동할 수 있다. 종료 코드는 통과 0, 규칙 위반 1, 명세 형식이나 실행 인자 오류 2다.

예제에서 두 번째 전이의 `"when": "crc_valid"` 조건을 제거하면 CRC가 틀린 프레임도 `receive → check → dispatch`로 처리된다. 검사기는 위반한 규칙 ID, 입력값과 각 전이의 JSON 위치를 출력한다. 조건을 복원하고 같은 규칙으로 다시 검사할 수 있다.

검사 범위는 명세에 적힌 도달 가능성이다. CRC 계산 결과는 입력으로 주어지며, 올바른 프레임이 반드시 처리되는지는 별도의 요구사항이다. C 코드 생성과 기존 C 개발 방식과의 비용 비교는 후속 실험이다.
