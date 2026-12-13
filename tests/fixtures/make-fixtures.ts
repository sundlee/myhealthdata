/**
 * 가짜(합성) 테스트 데이터를 만든다. 실제 data/ 파일은 쓰지 않는다.
 * 사용법: node tests/fixtures/make-fixtures.ts
 * 골든 파일은 process.ts(루트 또는 lib/core)로 계산한다.
 */
import { writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");

const STEP = 5 * 60_000;
const start = Date.UTC(2026, 10, 1, 0, 0, 0); // 2026-11-01T00:00
const end = Date.UTC(2026, 10, 4, 23, 55, 0); // 2026-11-04T23:55
const iso = (t: number) => new Date(t).toISOString().slice(0, 19);

const header = Array.from({ length: 14 }, (_, i) => `col${i}`).join(",");
const lines = [header];
const switchT = Date.UTC(2026, 10, 3, 0, 0, 0);
const aStart = start - 2 * 24 * 3_600_000; // AAA 센서 시작: 11-01 00:00보다 2일 전
let i = 0;
for (let t = start; t <= end; t += STEP, i++) {
  const isA = t < switchT;
  const tid = isA ? "AAA" : "BBB";
  const tx = isA ? (t - aStart) / 1000 : (t - switchT) / 1000;
  let v = String(120 + Math.round(40 * Math.sin(i / 20)));
  if (i === 100) v = "낮음";
  if (i === 200) v = "높음";
  const row = new Array(14).fill("");
  row[0] = String(i + 1);
  row[1] = iso(t);
  row[2] = "EGV";
  row[7] = v;
  row[12] = String(tx);
  row[13] = tid;
  lines.push(row.join(","));
}
const csv = lines.join("\n") + "\n";

const day = (d: string) => `${d} 12:00:00 +0900`;
const metric = (id: string, vals: number[]) => ({
  id,
  data_points: vals.map((value, k) => ({ timestamp: day(`2026-11-0${k + 1}`), value })),
});
const health = {
  export_date: "2026-11-05T09:00:00+09:00",
  metrics: [
    metric("HKQuantityTypeIdentifierStepCount", [8000]),
    metric("HKQuantityTypeIdentifierAppleExerciseTime", [30]),
    metric("HKQuantityTypeIdentifierVO2Max", [38.5]),
    metric("HKQuantityTypeIdentifierWalkingHeartRateAverage", [92]),
  ],
};
const json = JSON.stringify(health, null, 2) + "\n";

writeFileSync(join(HERE, "clarity-sample.csv"), csv, "utf8");
writeFileSync(join(HERE, "health-sample.json"), json, "utf8");

// 골든: 이동 전(루트) process.ts가 있으면 그것으로, 없으면 lib/core로 계산한다.
const old = join(ROOT, "process.ts");
const core = existsSync(old) ? old : join(ROOT, "lib", "core", "process.ts");
const { parseClarity, parseHealth, buildPayload } = await import(pathToUrl(core));
function pathToUrl(p: string) { return new URL(`file:///${p.replace(/\\/g, "/")}`).href; }
const payload = buildPayload(parseClarity(csv), parseHealth(json), "고정");
if (process.argv.includes("--golden") || existsSync(old)) {
  writeFileSync(join(HERE, "payload.golden.json"), JSON.stringify(payload, null, 2) + "\n", "utf8");
  console.log("golden written from", core);
}
console.log("fixtures written");
