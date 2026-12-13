import { normalizeName } from "./insights.ts";

export type LegacyItem = { name: string; amount: string | null };
export type LegacyMeal = {
  legacyKey: string;
  eatenAt: number;
  kind: "meal" | "supplement";
  unknown: boolean;
  items: LegacyItem[];
};

const AMOUNT =
  /\s*((?:\d+(?:\.\d+)?(?:\+\d+\/\d+|\/\d+)?|절반|조금|한모금|한줄)\s*(?:개|잔|알|줌|조각|포|팩|병|공기|스푼|숫가락|입|점|덩이|캡슐|줄|작은접시|g)?|1\/\d+)$/;

const MED = "고지혈증약";

/** 괄호 밖의 쉼표로만 나눈다. */
function splitTopLevel(s: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of s) {
    if (ch === "(" || ch === "（") depth++;
    else if (ch === ")" || ch === "）") depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) {
      parts.push(cur);
      cur = "";
    } else cur += ch;
  }
  parts.push(cur);
  return parts;
}

export function splitFood(food: string): LegacyItem[] {
  const items: LegacyItem[] = [];
  for (const raw of splitTopLevel(food)) {
    const text = raw.trim();
    if (!text) continue;
    const m = AMOUNT.exec(text);
    const name = m ? text.slice(0, m.index).trim() : text;
    if (m && name) items.push({ name, amount: m[1].trim() });
    else items.push({ name: text, amount: null });
  }
  return items;
}

export function legacyMeals(row: { id: string; date: string; hour: number; type: string; food: string }): LegacyMeal[] {
  const eatenAt = Date.parse(`${row.date}T${String(row.hour).padStart(2, "0")}:00:00Z`);
  const food = row.food.trim();
  if (food === "??") {
    return [{ legacyKey: row.id, eatenAt, kind: row.type === "식사" ? "meal" : "supplement", unknown: true, items: [] }];
  }
  const items = splitFood(food);
  if (row.type !== "식사") {
    return items.length ? [{ legacyKey: row.id, eatenAt, kind: "supplement", unknown: false, items }] : [];
  }
  const meds = items.filter(i => normalizeName(i.name) === MED);
  const rest = items.filter(i => normalizeName(i.name) !== MED);
  const out: LegacyMeal[] = [];
  if (rest.length) out.push({ legacyKey: row.id, eatenAt, kind: "meal", unknown: false, items: rest });
  if (meds.length) out.push({ legacyKey: row.id + "-med", eatenAt, kind: "supplement", unknown: false, items: meds });
  return out;
}

/** RFC 4180 방식 CSV 해석. 큰따옴표 안의 쉼표와 줄바꿈을 지킨다. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, "").replace(/\r/g, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') { cur += '"'; i++; } else quoted = false;
      } else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cur); cur = ""; }
    else if (ch === "\n") { row.push(cur); rows.push(row); row = []; cur = ""; }
    else cur += ch;
  }
  if (cur !== "" || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

/** 첫 줄을 머리글로 삼아 객체 배열로 바꾼다. */
export function parseCsvObjects(text: string): Record<string, string>[] {
  const [head, ...body] = parseCsv(text);
  return body
    .filter(r => r.some(c => c !== ""))
    .map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}
