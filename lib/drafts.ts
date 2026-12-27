/**
 * 작성 중인 기록의 임시 저장. 이 브라우저의 localStorage에만 둔다.
 * 로그인 메일의 링크는 새 탭에서 열리므로 sessionStorage는 쓰지 않는다.
 */
export type DraftKind = "meal" | "supplement" | "weight" | "bloodPressure";
/** id가 있으면 저장된 기록을 수정하던 것이다. day는 기록 화면의 날짜(YYYY-MM-DD)다. */
export interface DraftSlot { kind: DraftKind; day: string; id?: string }
interface Stored { savedAt: number; slot: DraftSlot; value: unknown }

const PREFIX = "draft:v1:";
const MAX_AGE_MS = 7 * 86_400_000;

export const draftKey = (s: DraftSlot) => `${PREFIX}${s.kind}:${s.id ?? s.day}`;

/** 기한이 지났거나 깨진 값은 지우고 null을 돌려준다. */
function load(key: string): Stored | null {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return null;
    try {
      const d = JSON.parse(raw) as Stored;
      if (d.slot && d.value && Date.now() - d.savedAt <= MAX_AGE_MS) return d;
    } catch {}
    localStorage.removeItem(key);
  } catch {} // 저장소를 쓸 수 없는 브라우저
  return null;
}

export function readDraft<T>(slot: DraftSlot): T | null {
  return (load(draftKey(slot))?.value as T | undefined) ?? null;
}

export function writeDraft(slot: DraftSlot, value: unknown): void {
  try { localStorage.setItem(draftKey(slot), JSON.stringify({ savedAt: Date.now(), slot, value } satisfies Stored)); } catch {}
}

export function removeDraft(slot: DraftSlot): void {
  try { localStorage.removeItem(draftKey(slot)); } catch {}
}

/** 남아 있는 임시 저장. 최근 것이 먼저다. */
export function listDrafts(): DraftSlot[] {
  let keys: string[] = [];
  try { keys = Object.keys(localStorage).filter((k) => k.startsWith(PREFIX)); } catch {}
  return keys.map(load).filter((d) => d !== null).sort((a, b) => b.savedAt - a.savedAt).map((d) => d.slot);
}
