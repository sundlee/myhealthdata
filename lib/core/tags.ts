/** 태그 구분자: 공백과 쉼표(반각, 전각, 모점). */
export const TAG_SEP = /[\s,，、]+/;

const key = (t: string) => t.toLowerCase();

/** 글자를 구분자로 나눠 태그 목록 뒤에 붙인다. 앞의 #은 떼고, 이미 있는 태그는 넣지 않는다. */
export function addTags(tags: string[], text: string): string[] {
  const out = [...tags];
  const seen = new Set(tags.map(key));
  for (const part of text.normalize("NFC").split(TAG_SEP)) {
    const tag = part.replace(/^#+/, "");
    if (tag === "" || seen.has(key(tag))) continue;
    seen.add(key(tag));
    out.push(tag);
  }
  return out;
}
