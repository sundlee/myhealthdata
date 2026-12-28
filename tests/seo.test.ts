import { describe, expect, test } from "vitest";
import { DESCRIPTION, pageMetadata } from "../lib/seo";
import * as main from "../app/(app)/page";
import * as log from "../app/(app)/log/page";
import * as insights from "../app/(app)/insights/page";
import * as settings from "../app/(app)/settings/page";

describe("SEO metadata", () => {
  test.each([
    ["/", main, "메인 - 나의 건강 데이터"],
    ["/log", log, "기록 - 나의 건강 데이터"],
    ["/insights", insights, "연관성 - 나의 건강 데이터"],
    ["/settings", settings, "설정 - 나의 건강 데이터"],
  ])("%s 페이지 제목과 설명, 이미지", (_path, mod, title) => {
    const m = (mod as { metadata: ReturnType<typeof pageMetadata> }).metadata;
    expect(m.title).toBe(title);
    expect(m.description).toBe(DESCRIPTION);
    expect(m.openGraph).toMatchObject({ title, description: DESCRIPTION, images: [{ url: "/myhealthdata.png" }] });
    expect(m.twitter).toMatchObject({ card: "summary_large_image", images: ["/myhealthdata.png"] });
  });

  test("설명 문구", () => {
    expect(DESCRIPTION).toBe("내 건강 데이터를 보여주고 입력하는 곳입니다.");
  });
});
