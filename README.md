# realtime

SSAFY WORLD 실시간 서버. Colyseus(WebSocket)로 접속, 이동 동기화, 전체 채팅을 처리한다. DB는 쓰지 않고 `api/`에 묻는다.

## 요구 사항

- Node 22.18+ 또는 24.12+ (`.nvmrc` 참고), pnpm
- Redis (`infra/`의 `docker compose up -d redis`)
- 실행 중인 `api/` 서버

## 환경 변수

`.env.example`을 복사해 `.env`로 쓴다.

| 이름 | 설명 |
| --- | --- |
| `PORT` | 서버 포트 (기본 2567) |
| `API_BASE_URL` | `api/` 주소 |
| `REDIS_URL` | Redis 주소 |
| `REALTIME_SERVICE_TOKEN` | `api/`의 `REALTIME_SERVICE_TOKEN`과 같은 값 (필수, `.env.example`은 비어 있으니 직접 채운다) |
| `ALLOWED_ORIGINS` | 접속을 허용할 Origin, 쉼표로 구분 (필수) |
| `BADWORD_API_URL` | 비속어 점수 API 주소(`badword-detector`를 직접 실행, 보통 `http://localhost:8001`. 실행 방법은 그 저장소 README). 비우면 필터를 끈다 |
| `BADWORD_THRESHOLD` | 문장 점수가 이 값 이상이면 비속어 어절을 `*`로 가린다 (기본 0.95) |
| `SPAWN_X`, `SPAWN_Y` | 접속 시 시작 위치 |
| `SURVIVAL_MIN_PLAYERS` | 서바이벌 시작 최소 인원 (기본 20) |
| `SURVIVAL_TIME_OFFSET_MS` | 서바이벌 일정을 앞으로 당긴다 (개발·테스트용, 운영은 비워 둔다. 기본 0) |

## 명령

- `pnpm dev`: 개발 서버
- `pnpm build` / `pnpm start`: 빌드 후 실행
- `pnpm type-check`: 타입 검사
- `pnpm test`: 테스트

## 동작

- 접속: 브라우저 쿠키를 `api/`의 `/api/auth/me/`로 확인하고, 내부 API로 닉네임·색상·공부 여부를 가져온다.
- 같은 계정의 두 번째 접속은 다른 방·다른 프로세스까지 거부한다 (`already-connected`). Redis에 계정별 잠금(60초 TTL, 20초마다 갱신)을 둔다.
- 옛 세션이 끊겨 재접속을 기다리는 중이면, 새 접속이 그 자리를 밀어내고 들어온다. 옛 토큰은 무효가 된다.
- 이동: 클라이언트가 보낸 위치를 이동 예산(속도)으로 검사한다. 어긋나면 `correction`으로 되돌린다. 벽 검사는 아직 없다.
- 채팅: 방(채널)마다 따로 오간다. 방은 만들어질 때 비어 있는 가장 낮은 채널 번호를 Redis(`world:channel:<번호>`, 60초 만료·20초 갱신)에서 가져간다. 채널마다 최근 50개를 Redis(`world:chat-history:<번호>`)에 두고 입장·재접속 때 `chat-history`로 보낸다. 저장에 성공한 메시지만 순서대로 전달하고, 저장은 한 번에 하나씩 하며, 차례가 온 뒤 3초 안에 저장하지 못하면 보낸 사람에게 `unavailable`을 준다. 200자(코드 포인트 기준), 5초에 5개. 제어 문자·보이지 않는 서식 문자(제로폭, 방향 조작)는 지운다.
- 비속어 필터: `BADWORD_API_URL`이 있으면 메시지마다 `badword-detector`의 `/v1/mask`를 호출해, 비속어 어절을 `*`로 가린 문장을 저장·전달한다(글자 수와 띄어쓰기는 그대로). 호출은 받는 즉시 병렬로 시작하고 전달 순서만 지킨다. 500ms 안에 응답이 없거나 오류가 나면 원문을 그대로 전달한다. 서버가 뜬 뒤 백그라운드로 점수 API를 워밍업해(동시 16건, 실패하면 3초 간격으로 최대 5회) 워커별 첫 요청 지연을 미리 치른다.
- 끊김: 15초 안에 같은 토큰으로 재접속하면 자리를 유지한다.
