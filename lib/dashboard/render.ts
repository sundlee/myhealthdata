/**
 * 대시보드 그리기. 예전 단일 페이지(template.html)의 스크립트를 옮겼다. 문구와 계산은 바꾸지 않았다.
 * 전역 D, V 대신 renderDashboard의 인자와 이 모듈 안의 상태를 쓴다.
 */
import { riseText, type MealRise } from "../core/insights";
import type { Payload } from "../core/process";
import { bmiByDay, HEIGHT_CM, mealMarkers } from "../core/overlay";
import type { BloodPressureIn, MealIn, MealMarker, TimeSpan } from "../core/types";
import { WINDOW_DAYS } from "../core/window";

type View = Payload["views"][number];
type BandKey = keyof View["cgm"]["bands"];
/** meals는 불러온 전체 식사 기록이다. 선택한 보기 구간에 맞춰 mealMarkers로 거른다. */
export interface DashboardExtra {
  meals: MealIn[]; weightByDate: Record<string, number>; notes: Record<string, string>;
  /** 식사별 혈당 상승폭. 식사 툴팁에 쓴다. */
  rises?: MealRise[];
  /** 달리기와 수면 구간. 일별 추이에 띠로 그린다. */
  runs?: TimeSpan[];
  sleeps?: TimeSpan[];
  /** 측정한 순서대로 둔다. */
  bloodPressures: BloodPressureIn[];
  /** 한국 오늘 날짜(YYYY-MM-DD) */
  today: string;
}

let root: HTMLElement | null = null;
let D: Payload | null = null;
let V: View | null = null;
/** 식사, 체중, 메모, 혈압 */
let X: DashboardExtra | null = null;
/** 일별 추이에서 고른 날짜(YYYY-MM-DD). 처음에는 오늘이다. */
let DAY = "";

const $ = (id: string) => root!.querySelector<HTMLElement>("#" + id)!;
const css = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const fmt = (n: number | null | undefined) => n == null ? "–" : Math.round(n).toLocaleString("ko-KR");
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const NS = "http://www.w3.org/2000/svg";

/** 혈당 데이터가 없어도 그릴 수 있는 섹션 */
const RECORDS_HTML = `<h2>BMI</h2>
<div class="sub" id="bmiDesc"></div>
<div class="card" id="bmiCard">
  <div class="chart" id="bmi"></div>
</div>

<h2>혈압</h2>
<div class="sub" id="bpDesc"></div>
<div class="card" id="bpCard">
  <div class="tiles" id="bpTiles"></div>
  <div class="legend">
    <span><i class="ln" style="background:var(--s1)"></i>수축기 (mmHg)</span>
    <span><i class="ln" style="background:var(--s2)"></i>이완기 (mmHg)</span>
  </div>
  <div class="chart" id="bp"></div>
</div>`;

const DASH_HTML = `
<div class="filterbar">
  <span class="sub">보기 구간</span>
  <div class="filters" id="viewSel" role="radiogroup" aria-label="보기 구간"></div>
</div>

<h2>혈당 요약</h2>
<div class="sub">국제 합의(ATTD 2019) 목표 기준과 비교합니다.</div>
<div class="sub" id="exNote"></div>
<div class="card hero">
  <div class="hero-main">
    <div class="sub">목표 범위(70–180 mg/dL) 안에 있던 시간</div>
    <div class="v" id="heroTir"></div>
    <div id="heroSt"></div>
  </div>
  <div class="tiles" id="tiles"></div>
</div>

<div class="card">
  <div class="ct">혈당 범위별 시간 비율</div>
  <div class="seg" id="seg" role="img"></div>
  <div class="legend" id="segLegend"></div>
</div>

<h2 id="traceTitle">일별 추이</h2>
<div class="sub">고른 날짜의 혈당을 보여줍니다. 일별 요약의 날짜를 눌러도 됩니다.</div>
<div class="card">
  <div class="dayhead">
    <div class="daybar" id="dayBar"></div>
    <div id="daySum"></div>
  </div>
  <div class="legend">
    <span><i class="ln" style="background:var(--s1)"></i>통계에 포함</span>
    <span><i class="ln" style="background:var(--ink2)"></i>센서 교체 직후 (통계에서 제외)</span>
    <span id="morningMarkLegend"></span>
    <span><i class="ln" style="background:var(--s2)"></i>식사</span>
    <span><i class="ln" style="background:var(--bm);height:3px"></i>북마크한 식사</span>
    <span><i class="ln" style="background:var(--run);height:10px;opacity:.45"></i>달리기</span>
    <span><i class="ln" style="background:var(--sleep);height:10px;opacity:.6"></i>수면</span>
    <span id="dayBpLegend"><i class="ln" style="background:var(--bp);width:3px;height:14px"></i>혈압 (위 수축기, 아래 이완기)</span>
  </div>
  <div class="chart" id="trace"></div>
  <div class="chart" id="dayBp"></div>
  <div id="dayInfo">
    <div class="sub" id="dayBpNote"></div>
    <ul class="daymeals" id="dayMeals"></ul>
  </div>
</div>

<h2>일별 요약</h2>
<div class="sub">혈당과 Apple 건강 데이터를 날짜별로 합쳤습니다.</div>
<div class="card tablewrap"><table id="dailyTbl"></table>
  <div class="note">* 측정 개수가 하루의 70% 미만인 날입니다 (시작일, 마지막 날, 센서 교체일).</div>
  <div class="note">† 센서 교체 직후 측정값을 뺀 날입니다. 이 날의 값은 남은 측정값으로만 계산했습니다.</div>
</div>

<h2 id="morningTitle">아침 혈당, 일 평균, 수면 시간</h2>
<div class="sub" id="morningDesc"></div>
<div class="card">
  <div class="tiles" id="morningTiles"></div>
  <div class="legend" id="morningLegend"></div>
  <div class="chart" id="morning"></div>
</div>

${RECORDS_HTML}

<h2>하루 혈당 패턴 (AGP)</h2>
<div class="sub">선택한 구간을 하루 24시간에 겹쳐 그렸습니다.</div>
<div class="card">
  <div class="legend">
    <span><i class="ln" style="background:var(--s1)"></i>중앙값</span>
    <span><i class="sw" style="background:var(--s1);opacity:.35"></i>25–75%</span>
    <span><i class="sw" style="background:var(--s1);opacity:.15"></i>5–95%</span>
  </div>
  <div class="chart" id="agp"></div>
</div>

<h2>활동</h2>
<div class="sub" id="healthNote"></div>
<div class="grid2">
  <div class="card"><div class="ct">일별 걸음 수</div><div class="sub" id="stepsAvg"></div><div class="chart" id="steps"></div></div>
  <div class="card"><div class="ct">일별 운동 시간 (분)</div><div class="sub" id="exerAvg"></div><div class="chart" id="exer"></div></div>
</div>

`;

/** 페이지 머리말의 기간 문구 */
export function periodText(p: Payload): string {
  const ALL = p.views[0].cgm;
  return `혈당 ${ALL.start} ~ ${ALL.end} (${ALL.days}일, ${ALL.nAll.toLocaleString()}회 측정)` +
    (p.hasHealth ? ` · Apple 건강 ${p.healthFrom} 부터 (센서 부착 이후)` : " · Apple 건강 데이터 없음") +
    ` · 불러온 시각 ${p.generated}`;
}

/** 꼬리말의 원본 문구 */
export function sourceText(p: Payload): string {
  return "원본: " + p.sources.join(", ");
}

/** root 안에 대시보드를 그린다. */
export function renderDashboard(el: HTMLElement, payload: Payload, extra: DashboardExtra): void {
  root = el; D = payload; X = extra;
  root.innerHTML = DASH_HTML;
  V = latestView();
  DAY = X.today;
  renderAll();
}

/** 혈당 데이터가 없을 때 최근 90일의 BMI와 혈압만 root 안에 그린다. */
export function renderRecords(el: HTMLElement, extra: DashboardExtra): void {
  root = el; D = null; V = null; X = extra;
  root.innerHTML = RECORDS_HTML;
  renderRecordCharts();
}

/** 테마나 화면 폭이 바뀌면 차트만 다시 그린다. 그린 대시보드가 없으면 아무것도 하지 않는다. */
export function redrawCharts(): void {
  if (!root?.isConnected) return;
  if (D && V) renderCharts(); else renderRecordCharts();
}

/* ---------- 보기 구간 선택 ---------- */
/** 고를 수 있는 보기 구간. 센서별이고 이른 센서가 먼저다. 통계를 낼 센서가 아직 없으면 전체 구간 하나를 쓴다. */
const sensorViews = () => D!.views.length > 1 ? D!.views.slice(1) : D!.views;
/** 가장 최근 센서. 처음 화면과 오늘은 오늘 혈당이 아직 없어도 이 구간으로 본다. */
const latestView = () => sensorViews()[sensorViews().length - 1];

/** 보기 구간을 바꾸고 전체를 다시 그린다. day가 없으면 그 구간의 첫날을 고른다. */
function setView(view: View, day?: string) {
  V = view;
  DAY = day ?? viewDays()[0];
  renderAll();
}

function renderSelector() {
  const d = D!;
  $("viewSel").innerHTML = sensorViews().map(v =>
    `<button type="button" role="radio" aria-checked="${v === V}" data-key="${v.key}">${v === V ? "<b aria-hidden=\"true\">✓</b> " : ""}${v.label}</button>`).join("");
  $("viewSel").querySelectorAll<HTMLButtonElement>("button").forEach(b => b.onclick = () => {
    setView(d.views.find(v => v.key === b.dataset.key)!);
  });
  // 버튼은 한 줄이고, 넘치면 옆으로 민다. 고른 버튼을 가운데로 옮긴다.
  const box = $("viewSel"), a = box.getBoundingClientRect();
  const b = box.querySelector<HTMLElement>('[aria-checked="true"]')!.getBoundingClientRect();
  box.scrollLeft += b.left - a.left - (a.width - b.width) / 2;
}

function status(ok: boolean, text: string) {
  return `<div class="st ${ok ? "ok" : "no"}"><span aria-hidden="true">${ok ? "✓" : "!"}</span>${text}</div>`;
}

function renderView() {
  const d = D!, v = V!;
  const C = v.cgm, B = C.bands;
  const notes: string[] = [];
  if (C.nExcluded) notes.push(`센서 교체(${C.sensorStarts.join(", ")}) 후 ${d.warmupHours}시간 동안의 측정값 ${C.nExcluded}개는 초기 오차로 보고 통계에서 뺐습니다.`);
  if (C.sensorStartKnown === false) notes.push("이 센서는 내보내기 기간 이전에 시작했습니다. 그래서 제외 구간이 없습니다.");
  if (C.sensorFrom) notes.push(`측정 구간: ${C.sensorFrom} ~ ${C.sensorTo}, 통계에 쓴 측정값 ${C.n.toLocaleString()}개.`);
  $("exNote").innerHTML = notes.join("<br>");
  $("heroTir").textContent = B.in + "%";
  const MG = C.morning;
  $("morningTitle").textContent = "아침 혈당, 일 평균, 수면 시간";
  $("morningDesc").textContent = `매일 ${d.morningTime}에 가장 가까운 측정값입니다 (앞뒤 ${d.morningGap}분 이내). 센서 교체 직후 측정값은 쓰지 않습니다.`;
  $("morningTiles").innerHTML = MG
    ? ([["평균", MG.mean, "mg/dL"], ["최저", MG.min, "mg/dL"], ["최고", MG.max, "mg/dL"], ["기록 일수", MG.days, "일"]] as const)
        .map(([l, val, u]) => `<div class="tile"><div class="l">${l}</div><div class="v">${val}<span class="u">${u}</span></div></div>`).join("")
    : `<div class="sub">이 구간에는 ${d.morningLabel} 측정값이 없습니다.</div>`;
  $("heroSt").innerHTML = status(B.in >= 70, B.in >= 70 ? "목표(70% 이상) 달성" : "목표(70% 이상) 미달");

  const tbr = +(B.low + B.vlow).toFixed(1);
  const tiles: [string, number, string, [boolean, string] | null][] = [
    ["평균 혈당", C.mean, "mg/dL", null],
    ["GMI (추정 당화혈색소)", C.gmi, "%", [C.gmi < 7, "목표 7% 미만"]],
    ["변동계수 (CV)", C.cv, "%", [C.cv <= 36, "목표 36% 이하"]],
    ["저혈당 시간 (<70)", tbr, "%", [tbr < 4, "목표 4% 미만"]],
    ["심한 저혈당 (<54)", B.vlow, "%", [B.vlow < 1, "목표 1% 미만"]],
    ["센서 착용률", C.wear, "%", [C.wear >= 70, "권장 70% 이상"]],
  ];
  $("tiles").innerHTML = tiles.map(([l, val, u, s]) =>
    `<div class="tile"><div class="l">${l}</div><div class="v">${val}<span class="u">${u}</span></div>${s ? status(s[0], s[1]) : ""}</div>`).join("");

  const SEG: [BandKey, string, string, boolean][] = [
    ["vlow", "매우 낮음 <54", "--vlow", false],
    ["low", "낮음 54–69", "--low", false],
    ["in", "목표 70–180", "--in", false],
    ["high", "높음 181–250", "--high", true],
    ["vhigh", "매우 높음 >250", "--vhigh", false],
  ];
  $("seg").setAttribute("aria-label", SEG.map(([k, n]) => `${n}: ${B[k]}%`).join(", "));
  $("seg").innerHTML = SEG.filter(([k]) => B[k] > 0).map(([k, n, c, dark]) =>
    `<div class="${dark ? "dark" : ""}" style="flex:${B[k]} 1 0;background:var(${c})" title="${n} mg/dL: ${B[k]}%">${B[k] >= 6 ? B[k] + "%" : ""}</div>`).join("");
  $("segLegend").innerHTML = SEG.map(([k, n, c]) =>
    `<span><i class="sw" style="background:var(${c})"></i>${n}: ${B[k]}%</span>`).join("");

  /* ---------- 일별 표 ---------- */
  $("dailyTbl").innerHTML =
    `<thead><tr><th>날짜</th><th>${d.morningTime}</th>` + "<th>평균 혈당</th><th>목표 범위</th><th>저혈당</th><th>최저</th><th>최고</th><th>걸음 수</th><th>운동(분)</th><th>체중 (kg)</th></tr></thead><tbody>" +
    v.daily.slice().reverse().map(r =>
      `<tr><td><button type="button" class="daylink" data-day="${r.date}" title="하루 보기">${r.date}</button>${r.n + r.excluded < 200 ? " *" : ""}${r.excluded ? " †" : ""}${X!.notes[r.date] ? `<div class="sub">${esc(X!.notes[r.date])}</div>` : ""}</td><td>${r.morning ?? "–"}</td><td>${r.mean}</td><td>${r.tir}%</td><td>${r.tbr}%</td><td>${r.min}</td><td>${r.max}</td><td>${fmt(r.steps)}</td><td>${r.exercise ?? "–"}</td><td>${X!.weightByDate[r.date] == null ? "–" : X!.weightByDate[r.date].toFixed(1)}</td></tr>`).join("") +
    "</tbody>";
  $("dailyTbl").querySelectorAll<HTMLButtonElement>("button").forEach(b => b.onclick = () => {
    setDay(b.dataset.day!);
    // 위에 고정된 보기 구간 막대에 제목이 가리지 않게 한다. 막대 높이는 화면 폭에 따라 다르다.
    $("traceTitle").style.scrollMarginTop = `${root!.querySelector<HTMLElement>(".filterbar")!.offsetHeight + 12}px`;
    $("traceTitle").scrollIntoView?.();
    $("daySel").focus({ preventScroll: true });
  });
}

/* ---------- 하루 보기 ---------- */
type TraceRow = [string, number, number];
const viewTrace = () => (D!.trace as TraceRow[]).filter(r => r[0] >= V!.from && r[0] <= V!.to);
/** 보기 구간에서 측정값이 있는 날짜. 이른 날짜가 먼저다. */
const viewDays = () => [...new Set(viewTrace().map(r => r[0].slice(0, 10)))];
/** 고른 날의 측정값. 오늘과 어느 보기 구간에도 없는 날(교체 직후라 통계가 없는 센서)은 전체에서 찾는다. */
const dayTrace = () => {
  const of = (rows: TraceRow[]) => rows.filter(r => r[0].startsWith(DAY));
  const own = DAY === X!.today ? [] : of(viewTrace());
  return own.length ? own : of(D!.trace as TraceRow[]);
};

/** 고른 날의 통계를 읽을 보기 구간 */
const dayView = () => DAY === X!.today ? D!.views[0] : V!;

/**
 * 화살표로 옮긴 날짜가 보기 구간 밖이면 그 날짜가 있는 센서로 보기 구간을 바꾼다.
 * 두 센서에 걸친 날은 지나온 쪽에 가까운 센서를 고른다. 해당하는 센서가 없으면 보기 구간을 유지한다.
 */
function stepDay(day: string, back: boolean) {
  const has = (v: View) => (D!.trace as TraceRow[]).some(r => r[0].startsWith(day) && r[0] >= v.from && r[0] <= v.to);
  const found = has(V!) ? [] : sensorViews().filter(has);
  moveTo(found.length ? (back ? found[found.length - 1] : found[0]) : V!, day);
}

/** 날짜와 보기 구간을 함께 바꾼다. 보기 구간이 그대로면 하루 보기만 다시 그린다. */
function moveTo(view: View, day: string) {
  if (view === V) return setDay(day);
  // 위쪽 카드의 높이가 바뀌어도 누르던 버튼이 같은 자리에 있게 한다.
  const top = $("dayBar").getBoundingClientRect().top;
  setView(view, day);
  const moved = $("dayBar").getBoundingClientRect().top - top;
  if (moved) scrollBy({ top: moved, behavior: "instant" });
}

function setDay(day: string) {
  DAY = day;
  renderDay();
  renderTrace();
}

/** 날짜 선택 칸과 고른 날의 요약, 식사 목록 */
function renderDay() {
  // 최근 날짜가 먼저다. 오늘은 측정값이 없거나 보기 구간 밖이어도 고를 수 있다.
  const today = X!.today, days = [...new Set([...viewDays(), DAY, today])].sort().reverse();
  const label = (d: string) => `${+d.slice(5, 7)}/${+d.slice(8)} (${"일월화수목금토"[new Date(d + "T00:00:00Z").getUTCDay()]})`;
  // 화살표는 보기 구간을 넘어 측정값이 있는 모든 날짜를 지난다.
  const all = [...new Set([...(D!.trace as TraceRow[]).map(r => r[0].slice(0, 10)), today])].sort(), i = all.indexOf(DAY);
  $("dayBar").innerHTML =
    `<button type="button" class="btn" aria-label="전날" ${i <= 0 ? "disabled" : ""}>‹</button>` +
    `<select id="daySel" aria-label="하루 보기 날짜">` +
    days.map(d => `<option value="${d}"${d === DAY ? " selected" : ""}>${label(d)}</option>`).join("") + "</select>" +
    `<button type="button" class="btn" aria-label="다음날" ${i === all.length - 1 ? "disabled" : ""}>›</button>` +
    `<button type="button" class="btn" ${DAY === today && V === latestView() ? "disabled" : ""}>오늘</button>`;
  const select = $("daySel") as HTMLSelectElement;
  const pick = (day: string) => { moveTo(day === today ? latestView() : V!, day); $("daySel").focus(); };
  select.onchange = () => pick(select.value);
  const [prev, next, now] = $("dayBar").querySelectorAll<HTMLButtonElement>("button");
  const step = (by: number, name: string) => {
    stepDay(all[i + by], by < 0);
    // 다시 그리면 누른 버튼이 새로 만들어진다. 키보드로 이어서 누를 수 있게 한다.
    const again = $("dayBar").querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!;
    (again.disabled ? $("daySel") : again).focus();
  };
  prev.onclick = () => step(-1, "전날");
  next.onclick = () => step(1, "다음날");
  now.onclick = () => pick(today);

  const row = dayView().daily.find(r => r.date === DAY);
  $("daySum").className = row ? "daysum" : "daysum sub";
  $("daySum").innerHTML = row
    ? [`평균 <b>${row.mean}</b> mg/dL`, `목표 범위 <b>${row.tir}%</b>`, `최저 <b>${row.min}</b>`, `최고 <b>${row.max}</b>`]
      .map(s => `<span>${s}</span>`).join(" · ")
    : dayTrace().length ? "센서 교체 직후의 측정값만 있어 통계가 없습니다." : "이 날의 혈당 데이터가 아직 없습니다.";
  const rises = new Map((X!.rises ?? []).map(r => [r.mealId, riseText(r)]));
  const meals = X!.meals.map(m => ({ m, at: new Date(m.eatenAt).toISOString() }))
    .filter(x => x.at.slice(0, 10) === DAY).sort((a, b) => a.m.eatenAt - b.m.eatenAt);
  $("dayMeals").innerHTML = meals.map(({ m, at }) => {
    const items = m.items.map(it => (it.amount ? `${it.name} ${it.amount}` : it.name)).join(", ") || "내용 불명";
    const rise = rises.get(m.id), memo = m.note?.trim();
    return `<li><span>${at.slice(11, 16)}</span><span class="sub">${m.kind === "meal" ? "식사" : "약·영양제"}</span><div>${esc(items)}` +
      (rise ? `<div class="sub">${esc(rise)}</div>` : "") + (memo ? `<div class="sub memo">메모: ${esc(memo)}</div>` : "") + "</div></li>";
  }).join("") || `<li class="sub">이 날의 식사 기록이 없습니다.</li>`;
}

/* ---------- 차트 엔진 ---------- */
function el(tag: string, attrs: Record<string, string | number>, parent?: Element): SVGElement {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, String(attrs[k]));
  if (parent) parent.appendChild(e);
  return e;
}
const tms = (s: string) => new Date(s).getTime();

function niceTicks(min: number, max: number, n: number): number[] {
  const step0 = (max - min) / n, mag = Math.pow(10, Math.floor(Math.log10(step0)));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= step0)!;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(+v.toFixed(6));
  return out;
}

interface ChartLine { ys: (number | null)[]; color: string; gap?: number; dots?: boolean }
interface ChartOpts {
  label?: string; h?: number; xs: number[]; yTicks?: number;
  x: { min: number; max: number; ticks: [number, string][] };
  y: { min: number; max: number };
  lines?: ChartLine[];
  areas?: { lo: number[]; hi: number[]; color: string; op: number }[];
  /**
   * 막대. y가 있으면 막대는 그 눈금을 따로 쓰고 오른쪽에 축을 그린다.
   * slot은 막대 하나가 차지하는 x 폭(x 단위)이다. 없으면 점 개수로 나눈다.
   */
  bars?: {
    ys: (number | null)[]; color: string; op?: number;
    y?: { min: number; max: number; ticks: number[]; fmt: (v: number) => string };
    slot?: number;
  };
  refs?: { y: number; label: string }[];
  markers?: MealMarker[];
  /** 측정값 하나를 짚는 세로선과 점. html은 툴팁의 내용이다. */
  reading?: { x: number; y: number; color: string; html: string };
  /** 시간 구간의 배경 띠 */
  bands?: { from: number; to: number; label: string; color: string; op: number }[];
  tip: (i: number) => string;
}

/** 툴팁을 x(svg 단위)의 오른쪽에 둔다. 자리가 없으면 왼쪽에 둔다. */
function placeTip(tip: HTMLElement, svg: SVGElement, W: number, x: number, top: number) {
  const rect = svg.getBoundingClientRect(), scale = rect.width / W, tw = tip.offsetWidth;
  let left = x * scale + 12; if (left + tw > rect.width) left = x * scale - tw - 12;
  tip.style.left = Math.max(0, left) + "px"; tip.style.top = (top * scale) + "px";
}

function chart(id: string, o: ChartOpts) {
  const box = $(id); box.innerHTML = "";
  const W = box.clientWidth || 600, H = o.h || 240;
  const ownBarAxis = !!o.bars?.y;
  const m = { l: 44, r: ownBarAxis ? 36 : o.refs ? 56 : 12, t: 10, b: 26 };
  const pw = W - m.l - m.r, ph = H - m.t - m.b;
  const sx = (v: number) => m.l + (v - o.x.min) / (o.x.max - o.x.min) * pw;
  const sy = (v: number) => m.t + ph - (Math.max(o.y.min, Math.min(o.y.max, v)) - o.y.min) / (o.y.max - o.y.min) * ph;
  const by = o.bars?.y;
  const sb = by ? (v: number) => m.t + ph - (Math.max(by.min, Math.min(by.max, v)) - by.min) / (by.max - by.min) * ph : sy;
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, height: H, role: "img", "aria-label": o.label || "" }, box);

  for (const t of niceTicks(o.y.min, o.y.max, o.yTicks || 4)) {
    el("line", { x1: m.l, x2: m.l + pw, y1: sy(t), y2: sy(t), stroke: css("--grid"), "stroke-width": 1 }, svg);
    el("text", { x: m.l - 6, y: sy(t) + 4, "text-anchor": "end", fill: css("--ink2"), "font-size": 11 }, svg).textContent = t.toLocaleString("ko-KR");
  }
  el("line", { x1: m.l, x2: m.l + pw, y1: m.t + ph, y2: m.t + ph, stroke: css("--axis") }, svg);
  let lastX = -1e9;
  for (const [v, lab] of o.x.ticks) {
    const x = sx(v);
    if (x < m.l - 1 || x > m.l + pw + 1 || x - lastX < 44) continue;
    lastX = x;
    el("text", { x, y: H - 6, "text-anchor": "middle", fill: css("--ink2"), "font-size": 11 }, svg).textContent = lab;
  }

  const bandLabels: (() => void)[] = [], labelRows: number[][] = [];
  for (const b of o.bands || []) {
    const x0 = Math.max(m.l, sx(b.from)), x1 = Math.min(m.l + pw, sx(b.to));
    if (x1 <= x0) continue;
    el("rect", { x: x0, y: m.t, width: x1 - x0, height: ph, fill: b.color, "fill-opacity": b.op }, svg);
    // 시작과 종료. 구간이 그래프 밖에서 시작하거나 끝나면 그 쪽은 그리지 않는다.
    for (const v of [b.from, b.to]) if (v >= o.x.min && v <= o.x.max) {
      el("line", { x1: sx(v), x2: sx(v), y1: m.t, y2: m.t + ph, stroke: b.color, "stroke-width": 1 }, svg);
    }
    // 이름표는 선과 겹쳐도 읽히게 나중에 그리고, 양 끝에서 잘리지 않게 안으로 민다.
    bandLabels.push(() => {
      const half = 58, x = Math.max(m.l + half, Math.min(m.l + pw - half, (x0 + x1) / 2));
      // 다른 이름표와 겹치면 다음 줄에 둔다.
      let row = 0;
      while (labelRows[row]?.some(other => Math.abs(other - x) < half * 2)) row++;
      (labelRows[row] ??= []).push(x);
      el("text", { x, y: m.t + 11 + row * 14, "text-anchor": "middle", fill: css("--ink"), "font-size": 11, stroke: css("--surface"), "stroke-width": 3, "paint-order": "stroke", "pointer-events": "none" }, svg).textContent = b.label;
    });
  }
  for (const a of o.areas || []) {
    let d = "";
    o.xs.forEach((x, i) => d += (i ? "L" : "M") + sx(x) + "," + sy(a.hi[i]));
    for (let i = o.xs.length - 1; i >= 0; i--) d += "L" + sx(o.xs[i]) + "," + sy(a.lo[i]);
    el("path", { d: d + "Z", fill: a.color, "fill-opacity": a.op }, svg);
  }
  if (o.bars) {
    const bars = o.bars;
    const slot = bars.slot ? sx(o.x.min + bars.slot) - sx(o.x.min) : pw / o.xs.length;
    const bw = Math.max(1, Math.min(24, bars.slot ? slot * 0.6 : slot - 2));
    o.xs.forEach((x, i) => {
      const v = bars.ys[i]; if (v == null) return;
      const x0 = sx(x) - bw / 2, y0 = sb(v), hgt = m.t + ph - y0, r = Math.min(4, bw / 2, hgt);
      el("path", { d: `M${x0},${m.t + ph}V${y0 + r}Q${x0},${y0} ${x0 + r},${y0}H${x0 + bw - r}Q${x0 + bw},${y0} ${x0 + bw},${y0 + r}V${m.t + ph}Z`, fill: bars.color, "fill-opacity": bars.op ?? 1 }, svg);
    });
    // 막대 전용 눈금: 오른쪽 축
    if (by) for (const t of by.ticks) {
      el("text", { x: m.l + pw + 6, y: sb(t) + 4, fill: css("--ink2"), "font-size": 11 }, svg).textContent = by.fmt(t);
    }
  }
  for (const r of o.refs || []) {
    el("line", { x1: m.l, x2: m.l + pw, y1: sy(r.y), y2: sy(r.y), stroke: css("--ink2"), "stroke-width": 1.5, "stroke-dasharray": "6 4" }, svg);
    // 오른쪽 여백을 막대 축이 쓰면 이름표는 선 위 왼쪽에 둔다.
    const lab = ownBarAxis
      ? el("text", { x: m.l + 4, y: sy(r.y) - 4, fill: css("--ink2"), "font-size": 11 }, svg)
      : el("text", { x: m.l + pw + 6, y: sy(r.y) + 4, fill: css("--ink2"), "font-size": 11 }, svg);
    lab.textContent = r.label;
  }
  for (const L of o.lines || []) {
    let d = "", pen = false;
    o.xs.forEach((x, i) => {
      const v = L.ys[i];
      if (v == null || (L.gap && i && x - o.xs[i - 1] > L.gap)) { pen = false; if (v == null) return; }
      d += (pen ? "L" : "M") + sx(x).toFixed(1) + "," + sy(v).toFixed(1); pen = true;
    });
    el("path", { d, fill: "none", stroke: L.color, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }, svg);
    if (L.dots) o.xs.forEach((x, i) => {
      const v = L.ys[i];
      if (v != null) el("circle", { cx: sx(x), cy: sy(v), r: 4, fill: L.color, stroke: css("--surface"), "stroke-width": 2 }, svg);
    });
  }

  // 호버: 크로스헤어 + 툴팁
  const cross = el("line", { y1: m.t, y2: m.t + ph, stroke: css("--axis"), "stroke-width": 1, visibility: "hidden" }, svg);
  const dot = el("circle", { r: 4, fill: (o.lines && o.lines[0] ? o.lines[0].color : o.bars!.color), stroke: css("--surface"), "stroke-width": 2, visibility: "hidden" }, svg);
  const tip = document.createElement("div"); tip.className = "tip"; box.appendChild(tip);
  const hit = el("rect", { x: m.l, y: m.t, width: pw, height: ph, fill: "transparent" }, svg);
  const move = (ev: PointerEvent) => {
    if (!o.xs.length) return;
    const rect = svg.getBoundingClientRect();
    const px = (ev.clientX - rect.left) * (W / rect.width);
    const xv = o.x.min + (px - m.l) / pw * (o.x.max - o.x.min);
    let lo = 0, hi = o.xs.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (o.xs[mid] < xv) lo = mid; else hi = mid; }
    const i = Math.abs(o.xs[lo] - xv) < Math.abs(o.xs[hi] - xv) ? lo : hi;
    // 나중에 그린(위에 있는) 선을 먼저 가리킨다.
    const L = (o.lines || []).slice().reverse().find(l => l.ys[i] != null);
    const yv = L ? L.ys[i] : o.bars ? o.bars.ys[i] : null;
    const cx = sx(o.xs[i]);
    cross.setAttribute("x1", String(cx)); cross.setAttribute("x2", String(cx)); cross.setAttribute("visibility", "visible");
    if (yv != null) {
      dot.setAttribute("cx", String(cx)); dot.setAttribute("cy", String(L ? sy(yv) : sb(yv))); dot.setAttribute("visibility", "visible");
      dot.setAttribute("fill", L ? L.color : o.bars!.color);
    } else dot.setAttribute("visibility", "hidden");
    tip.innerHTML = o.tip(i); tip.style.display = "block";
    placeTip(tip, svg, W, cx, m.t);
  };
  hit.addEventListener("pointermove", move as EventListener);
  hit.addEventListener("pointerdown", move as EventListener);
  hit.addEventListener("pointerleave", () => { tip.style.display = "none"; cross.setAttribute("visibility", "hidden"); dot.setAttribute("visibility", "hidden"); });

  // 식사와 아침 혈당의 세로선: 선 위에 올리거나 누르면 같은 툴팁 박스에 내용을 보여준다.
  const picks: { x: number; html: string }[] = [];
  const addPick = (x: number, html: string, attrs: Record<string, string> = {}) => {
    const self = { x, html };
    picks.push(self);
    const target = el("line", { x1: x, x2: x, y1: m.t, y2: m.t + ph, stroke: "transparent", "stroke-width": 10, style: "cursor:pointer", ...attrs }, svg);
    const show = (ev: PointerEvent) => {
      // 선이 붙어 있으면 누르는 영역이 겹친다. 가리킨 곳에서 가장 가까운 선을 고른다.
      const rect = svg.getBoundingClientRect(), px = (ev.clientX - rect.left) * (W / rect.width);
      const near = Number.isFinite(px) ? picks.reduce((a, c) => Math.abs(c.x - px) < Math.abs(a.x - px) ? c : a) : self;
      cross.setAttribute("visibility", "hidden"); dot.setAttribute("visibility", "hidden");
      tip.innerHTML = near.html; tip.style.display = "block";
      placeTip(tip, svg, W, near.x, m.t);
    };
    for (const type of ["pointerenter", "pointermove", "pointerdown"]) target.addEventListener(type, show as EventListener);
    target.addEventListener("pointerleave", () => { tip.style.display = "none"; });
  };
  for (const mk of o.markers || []) {
    const x = sx(tms(mk.t));
    if (x < m.l || x > m.l + pw) continue;
    el("line", { x1: x, x2: x, y1: m.t, y2: m.t + ph, stroke: css(mk.bookmarked ? "--bm" : "--s2"), "stroke-width": mk.bookmarked ? 3 : 1.5, ...(mk.precise ? {} : { "stroke-dasharray": "3 3" }), "pointer-events": "none" }, svg);
    const memo = mk.note?.trim();
    addPick(x, `${mk.t.replace("T", " ")}<br>${mk.bookmarked ? "북마크한 식사" : "식사"}: ${esc(mk.label)}${mk.rise ? `<br>${esc(mk.rise)}` : ""}${memo ? `<div class="memo">메모: ${esc(memo)}</div>` : ""}`);
  }
  if (o.reading) {
    const { y, color, html } = o.reading, x = sx(o.reading.x);
    el("line", { x1: x, x2: x, y1: m.t, y2: m.t + ph, stroke: color, "stroke-width": 1.5, "pointer-events": "none" }, svg);
    el("circle", { cx: x, cy: sy(y), r: 4, fill: color, stroke: css("--surface"), "stroke-width": 2, "pointer-events": "none" }, svg);
    addPick(x, html, { class: "reading" });
  }
  for (const draw of bandLabels) draw();
}

/** 분을 "7시간 12분"처럼 쓴다. */
function sleepText(min: number): string {
  const m = Math.round(min), h = Math.floor(m / 60), r = m % 60;
  return h ? `${h}시간${r ? ` ${r}분` : ""}` : `${r}분`;
}

function dayTicks(xs: number[], every: number): [number, string][] {
  const out: [number, string][] = [];
  if (!xs.length) return out;
  const d = new Date(xs[0]); d.setHours(0, 0, 0, 0);
  for (let t = d.getTime(); t <= xs[xs.length - 1]; t += 86400000 * every) {
    const k = new Date(t); out.push([t, `${k.getMonth() + 1}/${k.getDate()}`]);
  }
  return out;
}

/** 날짜마다 한 칸을 차지하는 x축 */
function dayAxisOf(from: string, to: string): ChartOpts["x"] {
  const a0 = tms(from + "T00:00"), a1 = tms(to + "T00:00"), days = (a1 - a0) / 86400000;
  return { min: a0 - 43200000, max: a1 + 43200000, ticks: dayTicks([a0, a1], days > 20 ? 7 : days > 8 ? 2 : 1) };
}

/**
 * 혈당이 아닌 기록을 보여줄 날짜 구간.
 * 고른 센서의 기간이다. 가장 최근 센서는 마지막 혈당 측정일이 아니라 오늘까지다.
 */
function recordRange(): { from: string; to: string } {
  const today = X!.today;
  if (!D || !V) {
    return { from: new Date(Date.parse(today + "T00:00:00Z") - WINDOW_DAYS * 86400000).toISOString().slice(0, 10), to: today };
  }
  const from = V.from.slice(0, 10), to = V.to.slice(0, 10);
  return { from, to: V === latestView() && today > to ? today : to };
}

/* ---------- 차트 그리기 ---------- */
/** 혈압 툴팁의 내용 */
function pressureText(b: BloodPressureIn): string {
  const memo = b.note?.trim();
  return `${b.date}${b.time ? ` ${b.time}` : ""}<br>수축기 <b>${b.systolic}</b> mmHg<br>이완기 <b>${b.diastolic}</b> mmHg` +
    (b.pulse != null ? `<br>맥박 ${b.pulse} bpm` : "") +
    (memo ? `<div class="memo">메모: ${esc(memo)}</div>` : "");
}

/** BMI와 혈압. 혈당 데이터가 없어도 그린다. */
function renderRecordCharts() {
  const S1 = css("--s1"), S2 = css("--s2");
  const { from: dayFrom, to: dayTo } = recordRange();
  const dayAxis = dayAxisOf(dayFrom, dayTo);

  // BMI
  const BMI = css("--bmi");
  const B = bmiByDay(X!.weightByDate, dayFrom, dayTo);
  $("bmiDesc").textContent = B.length
    ? `키 ${HEIGHT_CM}cm로 계산합니다. 점은 체중을 입력한 날입니다. 입력하지 않은 날은 앞선 체중을 씁니다.`
    : "이 구간에 쓸 체중 기록이 없습니다. 체중을 입력하면 BMI를 보여줍니다.";
  $("bmiCard").hidden = !B.length;
  if (!B.length) $("bmi").innerHTML = "";
  else {
    const vals = B.map(b => b.bmi);
    chart("bmi", {
      label: "날짜별 BMI", h: 200, xs: B.map(b => tms(b.date + "T00:00")),
      x: dayAxis,
      y: { min: Math.floor((Math.min(...vals) - .2) * 2) / 2, max: Math.ceil((Math.max(...vals) + .2) * 2) / 2 },
      // 점은 체중을 잰 날에만 찍는다. gap을 하루보다 짧게 두어 점 사이를 잇지 않는다.
      lines: [{ ys: B.map(b => b.weighedOn === b.date ? b.bmi : null), color: BMI, gap: 1, dots: true },
              { ys: vals, color: BMI }],
      tip: i => `${B[i].date}<br>BMI <b>${B[i].bmi.toFixed(1)}</b><br>체중 ${B[i].kg.toFixed(1)}kg` +
        (B[i].weighedOn === B[i].date ? "" : ` (${B[i].weighedOn} 입력)`),
    });
  }

  // 혈압
  const P = X!.bloodPressures.filter(b => b.date >= dayFrom && b.date <= dayTo);
  $("bpDesc").textContent = P.length
    ? "점은 측정 한 번입니다. 평균은 선택한 구간의 모든 측정값으로 계산합니다."
    : "이 구간에 혈압 기록이 없습니다. 기록 화면에서 혈압을 입력하면 보여줍니다.";
  $("bpCard").hidden = !P.length;
  if (!P.length) { $("bpTiles").innerHTML = ""; $("bp").innerHTML = ""; }
  else {
    const sys = P.map(b => b.systolic), dia = P.map(b => b.diastolic);
    const pulses = P.map(b => b.pulse).filter((p): p is number => p != null);
    const avg = (ns: number[]) => Math.round(ns.reduce((s, n) => s + n, 0) / ns.length);
    $("bpTiles").innerHTML = ([
      ["평균 혈압", `${avg(sys)}/${avg(dia)}`, "mmHg"],
      ["평균 맥박", pulses.length ? avg(pulses) : "–", pulses.length ? "bpm" : ""],
      ["측정 횟수", P.length, "회"],
    ] as const).map(([l, val, u]) =>
      `<div class="tile"><div class="l">${l}</div><div class="v">${val}${u && `<span class="u">${u}</span>`}</div></div>`).join("");
    // 날짜 눈금이 그날 칸의 가운데이므로 정오를 눈금 위에 둔다. 시각을 모르는 기록도 가운데에 둔다.
    const at = (b: BloodPressureIn) => tms(`${b.date}T${b.time ?? "12:00"}`) - 43200000;
    chart("bp", {
      label: "수축기와 이완기 혈압", h: 220, xs: P.map(at),
      x: dayAxis,
      y: { min: Math.floor((Math.min(...dia) - 5) / 10) * 10, max: Math.ceil((Math.max(...sys) + 5) / 10) * 10 },
      lines: [{ ys: dia, color: S2, dots: true }, { ys: sys, color: S1, dots: true }],
      tip: i => pressureText(P[i]),
    });
  }
}

const glucoseRefs = [{ y: 180, label: "180 상한" }, { y: 70, label: "70 하한" }];

/** 고른 날짜의 아침 혈당 표시. 일별 요약과 아침 혈당 그래프에 쓰는 값과 같다. 값이 없으면 undefined. */
function morningReading(): ChartOpts["reading"] {
  const view = dayView(), at = D!.morningTime;
  const m = view.morning.find(r => r.date === DAY), mean = view.daily.find(r => r.date === DAY)?.mean;
  if (!m) return undefined;
  const diff = mean == null ? 0 : m.value - mean;
  return {
    x: tms(`${DAY}T${at}`), y: m.value, color: css("--s1"),
    html: `${DAY} ${at}<br>아침 혈당 <b>${m.value}</b> mg/dL` +
      (mean == null ? "" : `<br>일 평균 ${mean} mg/dL` + (diff ? `보다 ${Math.abs(diff)} ${diff > 0 ? "높음" : "낮음"}` : "과 같음")) +
      (m.time === at ? "" : `<br>측정 시각 ${m.time}`),
  };
}

/** 일별 추이. 고른 날짜의 0시부터 24시까지 그린다. */
function renderTrace() {
  const day = DAY, d0 = tms(day + "T00:00");
  const T = dayTrace(), tx = T.map(r => tms(r[0]));
  const bandsOf = (spans: TimeSpan[] | undefined, name: string, color: string, op: number) =>
    (spans ?? []).filter(r => r.from < day + "T24:00" && r.to > day + "T00:00")
      .map(r => ({ from: tms(r.from), to: tms(r.to), label: `${name} ${r.from.slice(11)}–${r.to.slice(11)}`, color, op }));
  const bands = [...bandsOf(X!.sleeps, "수면", css("--sleep"), .28), ...bandsOf(X!.runs, "달리기", css("--run"), .18)];
  const reading = morningReading();
  $("morningMarkLegend").hidden = !reading;
  $("morningMarkLegend").innerHTML = `<i class="ln" style="background:var(--s1);width:2px;height:14px"></i>아침 혈당 (${D!.morningTime})`;
  chart("trace", {
    label: `${day} 혈당 추이`, h: 260, xs: tx,
    x: { min: d0, max: d0 + 86400000, ticks: [0, 3, 6, 9, 12, 15, 18, 21, 24].map(h => [d0 + h * 3600000, `${String(h).padStart(2, "0")}:00`]) },
    y: { min: 40, max: Math.max(250, Math.ceil(Math.max(...T.map(r => r[1])) / 50) * 50) },
    lines: [{ ys: T.map(r => r[2] ? null : r[1]), color: css("--s1"), gap: 30 * 60000 },
            { ys: T.map(r => r[2] ? r[1] : null), color: css("--ink2"), gap: 30 * 60000 }],
    refs: glucoseRefs,
    bands,
    markers: mealMarkers(X!.meals, day + "T00:00", day + "T23:59", X!.rises),
    reading,
    tip: i => `${T[i][0].replace("T", " ")}<br><b>${T[i][1]}</b> mg/dL${T[i][2] ? "<br>센서 교체 직후 · 통계에서 제외" : ""}` +
      bands.filter(r => tx[i] >= r.from && tx[i] <= r.to).map(r => `<br>${r.label}`).join(""),
  });
  renderDayPressure();
}

/**
 * 고른 날짜의 혈압. 혈당 그래프 바로 아래에 같은 시간축으로 그린다.
 * 혈당과 단위가 달라 눈금을 겹치지 않는다. 막대의 위쪽 끝은 수축기, 아래쪽 끝은 이완기다.
 */
function renderDayPressure() {
  const all = X!.bloodPressures.filter(b => b.date === DAY), untimed = all.filter(b => !b.time);
  const value = (b: BloodPressureIn) => `${b.systolic}/${b.diastolic}`;
  $("dayBpNote").textContent = untimed.length ? `혈압 ${untimed.map(value).join(", ")} mmHg (시각 없음)` : "";
  const box = $("dayBp"), P = all.filter(b => b.time);
  box.innerHTML = "";
  box.hidden = $("dayBpLegend").hidden = !P.length;
  if (!P.length) return;

  // 좌우 여백은 기준선이 있는 혈당 그래프(chart의 refs)와 같아야 시각이 위아래로 맞는다.
  const W = box.clientWidth || 600, H = 104, m = { l: 44, r: 56, t: 22, b: 8 };
  const pw = W - m.l - m.r, ph = H - m.t - m.b, color = css("--bp"), d0 = tms(DAY + "T00:00");
  // 날마다 높이를 비교할 수 있게 눈금은 고정하고, 벗어난 값이 있을 때만 넓힌다.
  const min = Math.min(60, ...P.map(b => b.diastolic)), max = Math.max(140, ...P.map(b => b.systolic));
  const sy = (v: number) => m.t + ph - (v - min) / (max - min) * ph;
  const pts = P.map(b => ({ b, x: m.l + (tms(`${DAY}T${b.time}`) - d0) / 86400000 * pw }));
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, height: H, role: "img", "aria-label": `${DAY} 혈압: ${P.map(b => `${b.time} ${value(b)}`).join(", ")}` }, box);
  el("text", { x: 0, y: 11, fill: css("--ink2"), "font-size": 11 }, svg).textContent = "혈압 (mmHg)";
  for (const t of [80, 120]) {
    el("line", { x1: m.l, x2: m.l + pw, y1: sy(t), y2: sy(t), stroke: css("--grid"), "stroke-width": 1 }, svg);
    el("text", { x: m.l - 6, y: sy(t) + 4, "text-anchor": "end", fill: css("--ink2"), "font-size": 11 }, svg).textContent = String(t);
  }
  for (const { b, x } of pts) {
    el("line", { x1: x, x2: x, y1: sy(b.systolic), y2: sy(b.diastolic), stroke: color, "stroke-width": 3 }, svg);
    for (const v of [b.systolic, b.diastolic]) el("circle", { cx: x, cy: sy(v), r: 4, fill: color, stroke: css("--surface"), "stroke-width": 2 }, svg);
  }
  // 숫자가 겹치면 나중에 잰 값만 쓴다.
  let nextX = Infinity;
  for (const { b, x } of pts.slice().reverse()) {
    const lx = Math.max(m.l + 20, x);
    if (nextX - lx < 46) continue;
    nextX = lx;
    // 숫자 밑에 있는 다른 막대가 더 높으면 그 위에 쓴다.
    const top = Math.max(...pts.filter(p => Math.abs(p.x - lx) < 24).map(p => p.b.systolic));
    el("text", { x: lx, y: sy(top) - 8, "text-anchor": "middle", fill: css("--ink"), "font-size": 11, stroke: css("--surface"), "stroke-width": 3, "paint-order": "stroke" }, svg).textContent = value(b);
  }

  const tip = document.createElement("div"); tip.className = "tip"; box.appendChild(tip);
  const hit = el("rect", { x: m.l, y: 0, width: pw, height: H, fill: "transparent" }, svg);
  const move = (ev: PointerEvent) => {
    const rect = svg.getBoundingClientRect(), px = (ev.clientX - rect.left) * (W / rect.width);
    const near = pts.reduce((a, c) => Math.abs(c.x - px) < Math.abs(a.x - px) ? c : a);
    // 이어서 잰 값은 막대가 붙어 있어 따로 가리킬 수 없다. 함께 적는다.
    tip.innerHTML = pts.filter(p => Math.abs(p.x - near.x) < 8).map(p => `<div>${pressureText(p.b)}</div>`).join("");
    tip.style.display = "block";
    placeTip(tip, svg, W, near.x, m.t);
  };
  hit.addEventListener("pointermove", move as EventListener);
  hit.addEventListener("pointerdown", move as EventListener);
  hit.addEventListener("pointerleave", () => { tip.style.display = "none"; });
}

function renderCharts() {
  const d = D!, v = V!;
  const S1 = css("--s1"), MEAN = css("--s2"), SLEEP = css("--ink2");
  const refs = glucoseRefs;

  // AGP
  const A = v.agp, ax = A.map(r => r[0]);
  const hh = (m: number) => String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(Math.floor(m % 60)).padStart(2, "0");
  chart("agp", {
    label: "시간대별 혈당 분포", h: 280, xs: ax,
    x: { min: 0, max: 1440, ticks: [0, 180, 360, 540, 720, 900, 1080, 1260, 1440].map(t => [t, hh(t % 1440 === 0 && t ? 1439.9 : t).replace("23:59", "24:00")]) },
    y: { min: 40, max: Math.max(250, Math.ceil(Math.max(...A.map(r => r[5])) / 50) * 50) },
    areas: [{ lo: A.map(r => r[1]), hi: A.map(r => r[5]), color: S1, op: .12 },
            { lo: A.map(r => r[2]), hi: A.map(r => r[4]), color: S1, op: .28 }],
    lines: [{ ys: A.map(r => r[3]), color: S1 }],
    refs,
    tip: i => `${hh(A[i][0] - 7.5)}–${hh(A[i][0] + 7.5)}<br>중앙값 <b>${A[i][3]}</b> mg/dL<br>25–75%: ${A[i][2]}–${A[i][4]}<br>5–95%: ${A[i][1]}–${A[i][5]}`,
  });

  renderTrace();

  // 아침 기준 시각 혈당
  // 같은 날짜에 일 평균 혈당을 선으로, 수면 시간(깬 날짜 기준)이 있으면 막대로 겹쳐 그린다.
  const MG = v.morning;
  const sleep = new Map((d.health.sleep ?? []).filter(([k]) => k >= v.from.slice(0, 10) && k <= v.to.slice(0, 10)));
  const showSleep = MG.length > 0 && sleep.size > 0;
  const dayMean = new Map(v.daily.map(r => [r.date, r.mean]));
  $("morningLegend").innerHTML = MG.length
    ? `<span><i class="ln" style="background:${S1}"></i>${d.morningTime} 혈당</span>` +
      `<span><i class="ln" style="background:${MEAN}"></i>일 평균 혈당</span>` +
      (showSleep ? `<span><i class="sw" style="background:${SLEEP};opacity:.35"></i>전날 밤 수면 시간 (오른쪽 축)</span>` : "")
    : "";
  const dayFrom = v.from.slice(0, 10), dayTo = v.to.slice(0, 10);
  const dayAxis = dayAxisOf(dayFrom, dayTo);
  if (!MG.length) $("morning").innerHTML = "";
  else {
    const byDate = new Map(MG.map(r => [r.date, r]));
    const dates = [...new Set([...byDate.keys(), ...dayMean.keys(), ...(showSleep ? sleep.keys() : [])])].sort();
    const xs = dates.map(k => tms(k + "T00:00"));
    const ys = dates.map(k => byDate.get(k)?.value ?? null);
    const means = dates.map(k => dayMean.get(k) ?? null);
    const glucose = [...ys, ...means].filter((y): y is number => y != null);
    const sleepH = dates.map(k => (showSleep && sleep.has(k) ? sleep.get(k)! / 60 : null));
    const maxH = Math.max(12, Math.ceil(Math.max(0, ...sleepH.map(h => h ?? 0)) / 2) * 2);
    chart("morning", {
      label: `${d.morningLabel} 혈당, 일 평균 혈당${showSleep ? ", 수면 시간" : ""}`, h: 220, xs,
      x: dayAxis,
      y: { min: 40, max: Math.max(200, Math.ceil(Math.max(...glucose) / 50) * 50) },
      ...(showSleep ? {
        bars: {
          ys: sleepH, color: SLEEP, op: 0.35, slot: 86400000,
          y: { min: 0, max: maxH, ticks: niceTicks(0, maxH, 3), fmt: (h: number) => `${h}h` },
        },
      } : {}),
      // 아침 혈당을 위에 그린다. 호버 점도 아침 혈당을 먼저 가리킨다.
      lines: [{ ys: means, color: MEAN, gap: 1.5 * 86400000, dots: true },
              { ys, color: S1, gap: 1.5 * 86400000, dots: true }],
      refs,
      tip: i => {
        const r = byDate.get(dates[i]), mv = means[i], h = sleepH[i];
        return (r ? `${r.date} ${r.time}<br>${d.morningTime} 혈당 <b>${r.value}</b> mg/dL` : `${dates[i]}<br>${d.morningTime} 혈당 없음`) +
          (mv != null ? `<br>일 평균 ${mv} mg/dL` : "") +
          (h != null ? `<br>수면 ${sleepText(h * 60)}` : "");
      },
    });
  }

  renderRecordCharts();

  // Apple 건강: 센서 부착 이후 + 선택한 보기 구간
  const lastH = d.health.steps.length ? d.health.steps[d.health.steps.length - 1][0] : v.to.slice(0, 10);
  const from = v.from.slice(0, 10) > d.healthFrom ? v.from.slice(0, 10) : d.healthFrom;
  const recTo = recordRange().to;
  const to = recTo < lastH ? recTo : lastH;
  const pick = (arr: [string, number][]) => arr.filter(r => r[0] >= from && r[0] <= to);
  const x0 = tms(from + "T00:00"), x1 = tms(to + "T00:00");
  const span2 = (x1 - x0) / 86400000, every = span2 > 20 ? 7 : span2 > 8 ? 2 : 1;
  const ticks = dayTicks([x0, x1], every);
  $("healthNote").textContent = d.hasHealth
    ? `센서 부착 이후의 Apple 건강 데이터만 씁니다. 표시 구간: ${from} ~ ${to}.`
    : "Apple 건강 데이터가 없습니다. \"새 파일 불러오기\"로 HealthExport JSON 파일을 불러오세요.";
  const avgText = (arr: [string, number][], unit: string, digits: number) => arr.length
    ? `평균 ${(arr.reduce((s, r) => s + r[1], 0) / arr.length).toLocaleString("ko-KR", { maximumFractionDigits: digits })} ${unit} · ${arr.length}일 기록` : "기록 없음";

  for (const [id, arr, unit, name] of [["steps", pick(d.health.steps), "걸음", "걸음 수"], ["exer", pick(d.health.exercise), "분", "운동 시간"]] as const) {
    $(id === "steps" ? "stepsAvg" : "exerAvg").textContent = avgText(arr, unit, 0);
    if (!arr.length) { $(id).textContent = ""; continue; }
    const xs = arr.map(r => tms(r[0] + "T00:00"));
    chart(id, {
      label: name, h: 200, xs,
      x: { min: x0 - 43200000, max: x1 + 43200000, ticks },
      y: { min: 0, max: Math.max(...arr.map(r => r[1])) * 1.08 || 1 },
      bars: { ys: arr.map(r => r[1]), color: S1 },
      tip: i => `${arr[i][0]}<br><b>${fmt(arr[i][1])}</b> ${unit}`,
    });
  }
}
function renderAll() { renderSelector(); renderView(); renderDay(); renderCharts(); }
