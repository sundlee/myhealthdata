/**
 * health.html을 만든다.
 *
 * 사용법: node build.ts   (Node 22.18 이상. 별도 설치 없음)
 *
 * 1. process.ts에서 타입 정보를 지운다.
 * 2. 그 코드를 template.html 안에 넣어 health.html로 저장한다.
 *    health.html에는 건강 데이터가 들어가지 않는다. 데이터는 페이지에서 "새 파일 불러오기"로 읽는다.
 * 3. data/ 폴더에 파일이 있으면 같은 계산을 실행해 결과를 콘솔에 보여준다 (점검용).
 */
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import module from "node:module";
import { parseClarity, parseHealth, buildPayload } from "./lib/core/process.ts";

const ROOT = dirname(fileURLToPath(import.meta.url));
const DATA = join(ROOT, "data");
const OUT = join(ROOT, "health.html");

// stripTypeScriptTypes는 실험 기능이라 경고를 출력한다. 이 경고만 숨긴다.
const emitWarning = process.emitWarning;
process.emitWarning = ((w: string | Error, ...rest: unknown[]) => {
  if (String(w).includes("stripTypeScriptTypes")) return;
  (emitWarning as (...a: unknown[]) => void).call(process, w, ...rest);
}) as typeof process.emitWarning;

/** process.ts -> 브라우저에서 실행할 수 있는 JavaScript (전역 객체 Core) */
function coreScript(): string {
  const ts = readFileSync(join(ROOT, "lib", "core", "process.ts"), "utf8");
  const js = module.stripTypeScriptTypes(ts).replace(/^export\s+/gm, "");
  return `(() => {\n${js}\nreturn { parseClarity, parseHealth, buildPayload };\n})()`;
}

function newest(prefix: string, ext: string): string | null {
  if (!existsSync(DATA)) return null;
  const files = readdirSync(DATA)
    .filter(f => f.startsWith(prefix) && f.toLowerCase().endsWith(ext))
    .map(f => join(DATA, f));
  if (!files.length) return null;
  return files.reduce((a, b) => (statSync(a).mtimeMs >= statSync(b).mtimeMs ? a : b));
}

function main(): void {
  const html = readFileSync(join(ROOT, "template.html"), "utf8")
    .replace("/*__CORE__*/null", () => coreScript());
  writeFileSync(OUT, html, "utf8");
  console.log(`생성 완료: ${OUT}`);
  console.log("데이터는 페이지에서 \"새 파일 불러오기\"로 읽습니다.");

  // 점검: data/ 폴더의 파일로 같은 계산을 실행한다.
  const csv = newest("Clarity", ".csv");
  if (!csv) return;
  const json = newest("HealthExport", ".json");
  const p = buildPayload(
    parseClarity(readFileSync(csv, "utf8")),
    json ? parseHealth(readFileSync(json, "utf8")) : null,
    "점검",
  );
  console.log("\n[점검] data/ 폴더 파일로 계산한 결과:");
  for (const v of p.views) {
    const s = v.cgm;
    console.log(`  ${v.label}: 사용 ${s.n}개/제외 ${s.nExcluded}개 평균 ${s.mean} GMI ${s.gmi}% ` +
      `CV ${s.cv}% TIR ${s.bands.in}% 아침(${p.morningTime}) 평균 ${s.morning?.mean ?? "-"}`);
  }
}

main();
