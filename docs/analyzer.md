# Zera v0.1 log analyzer benchmark · Zera v0.1 로그 분석기 비교 기준

## Input and output · 입력과 출력

Read a single Modbus RTU capture. Each record includes milliseconds since boot, channel, slot, direction, byte count and a hexadecimal frame. Ignore unrelated console messages. In the [synthetic capture](../examples/sample.log), two simulated devices echo register addresses as values.

Modbus RTU 전용 캡처 한 개를 파일로 읽는다. 각 줄은 부팅 후 경과 시간(ms), 채널과 슬롯, 방향, 바이트 수, 16진수 프레임을 담는다. 다른 콘솔 메시지는 건너뛴다. [합성 로그](../examples/sample.log)는 가상 장비 두 대가 레지스터 주소를 값으로 돌려주는 예다.

Write one JSON object to stdout. For CRC errors, write the line number, channel, slot and direction to stderr. Exit with 0 on completion or 2 for argument or file errors.

결과는 stdout에 JSON 한 건으로 쓴다. CRC가 틀리면 stderr에 줄 번호, 채널, 슬롯, 방향을 남긴다. 분석을 마치면 종료 코드 0, 인자나 파일 오류는 2다.

## Requirements and acceptance criteria · 최초 요구사항과 합격 조건

- Use CRC-16 with initial value 0xFFFF, reflected polynomial 0xA001 and low byte first. Skip CRC evaluation for truncated records and length mismatches.<br>
  CRC-16 초기값은 0xFFFF, 반전 다항식은 0xA001이며 하위 바이트가 먼저 온다. 길이가 맞지 않거나 잘린 줄은 CRC 계산에서 제외한다.
- Track the latest TX per channel. Support FC 03 and 04 reads of 1–125 registers. Match slot, device address and function code. Keep waiting if another device responds first.<br>
  채널마다 최근 TX 한 건을 추적한다. FC 03과 04로 레지스터 1~125개를 읽는 요청을 지원한다. 같은 슬롯, 장비 주소, 기능 코드의 응답만 짝짓는다. 다른 장비의 RX가 먼저 와도 원래 요청을 계속 기다린다.
- Check the returned length against the request. Compute mean and maximum latency from TX and RX timestamps for valid responses. Both are null if none qualify. Count exceptions separately.<br>
  정상 응답은 요청 개수와 데이터 길이가 맞아야 한다. TX와 RX 기록 시각의 차이로 평균과 최대 지연을 구한다. 정상 응답이 없으면 둘 다 null이다. 예외 응답은 따로 센다.
- Count a timeout only for an explicit `RX len=0  (무응답)` matching a pending request. POLL covers the whole slot. A new TX, POLL, a gap or EOF leaves unanswered requests unresolved. The dropped count reflects reported losses. Silent console losses cannot be detected.<br>
  유효한 요청 뒤에 같은 슬롯에서 `RX len=0  (무응답)`이 찍힌 경우만 timeouts로 센다. POLL은 슬롯 전체 결과다. 새 TX, POLL, 출력 누락 표시, 파일 끝까지 결과가 확인되지 않은 요청은 unresolved에 남긴다. dropped는 누락된 기록 수다. 콘솔에서 표시 없이 사라진 줄은 식별할 수 없다.
- Expect five requests, two valid responses (30 and 50 ms), one timeout and two unresolved requests in 13 lines. Count the CRC error on line eight, one foreign response, one truncated line and two dropped records separately from request outcomes.<br>
  합성 로그 13줄에서 요청 5건, 정상 응답 2건(30 ms, 50 ms), 무응답 1건, 미확정 2건이어야 한다. 8번째 줄 CRC 오류, 다른 장비 응답, 잘린 줄은 각각 1건이고 누락 기록은 2건이다. 오류 건수는 요청 결과와 별도로 센다.

## Benchmark · 비교 실험

The benchmark repeats the sample 10,000 times for 130,000 lines on macOS ARM64 with Node.js 26.13.1 and clang 23.1.7. Each command ran five times in a fresh process, alternating order. Medians from `/usr/bin/time -l` include startup and exclude compilation.

macOS ARM64, Node.js 26.13.1, clang 23.1.7에서 합성 로그를 10,000번 이어 붙인 13만 줄을 읽었다. 실행 순서를 번갈아 바꾸며 각 명령을 새 프로세스로 5회 실행했다. 아래는 `/usr/bin/time -l` 측정값의 중앙값이다. 시작 비용은 포함하고 빌드 시간은 제외했다.

| Program / 실행 파일 | Elapsed / 경과 시간 | Peak RSS / 최대 RSS |
|---|---:|---:|
| Node.js · analyze.mts | 0.12 s | 117,194,752 B |
| Native / 네이티브 analyzer | 0.02 s | 1,802,240 B |

All counters matched, including 50,000 requests and 20,000 valid responses. Both programs identified the same 10,000 CRC error locations. Native runs took 0.02–0.08 s. Parser and startup costs differ between implementations. Field data and Linux measurements are pending.

요청 5만 건과 정상 응답 2만 건을 포함한 모든 집계값, CRC 오류 1만 건의 위치가 일치했다. 네이티브 실행 시간 범위는 0.02~0.08초였다. 이 비교에는 로그 파서와 프로세스 시작 비용 차이도 포함된다. 실제 장비 로그와 Linux에서의 측정은 남아 있다.

A proposed change is to group statistics by channel and device address while retaining global totals. Combine slots that share an address on one channel. Give both implementations identical requirements and inputs, then measure tokens, revisions and elapsed time until their results agree. Token usage and development time for the initial TypeScript implementation were not recorded.

첫 변경 과제 후보는 채널과 장비 주소별 통계 추가다. 기존 전체 통계를 유지하고 슬롯 번호가 다른 같은 주소는 같은 채널 안에서 합산한다. 두 구현에 같은 요청과 입력을 주고 결과가 일치할 때까지의 토큰 수, 수정 횟수, 시간을 비교한다. 최초 TypeScript 작성 당시의 토큰 수와 개발 시간은 측정하지 못했다.
