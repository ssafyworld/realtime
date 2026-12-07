// 막 뜬 모델 서버에서 워밍업 유무에 따른 첫 요청 지연 비교. 실행 전 컨테이너를 새로 띄운다.
// 사용: node node_modules/vite-node/dist/cli.mjs bench/warmupEffect.ts <warm|cold>
import { createBadwordFilter } from '../src/chat/chatFilter.ts'

const mode = process.argv[2] ?? 'cold'
const url = 'http://127.0.0.1:8001'
const filter = createBadwordFilter(url, 0.95)
if (mode === 'warm') {
  const t = performance.now()
  console.log('warmup', await filter.warmup!(), `${(performance.now() - t).toFixed(0)}ms`)
}
// 실사용처럼 서로 다른 문장을 순차 + 동시로 보내 첫 몇 건의 지연을 본다.
const lat: number[] = []
for (let i = 0; i < 12; i++) {
  const text = `안녕하세요 오늘 던전 같이 가실 분 ${mode}-${Date.now()}-${i}`
  const t = performance.now()
  const r = await fetch(`${url}/v1/score`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) })
  await r.json()
  lat.push(performance.now() - t)
}
console.log(mode, '순차 12건(ms):', lat.map((v) => v.toFixed(0)).join(' '), ' | 200ms 초과:', lat.filter((v) => v > 200).length)
