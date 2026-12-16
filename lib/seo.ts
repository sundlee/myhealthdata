import type { Metadata } from "next";

export const SITE_URL = "https://myhealthdata-beta.vercel.app";
export const SITE_NAME = "나의 건강 데이터";
export const DESCRIPTION = "내 건강 데이터를 보여주고 입력하는 곳입니다.";
const IMAGE = { url: "/myhealthdata.png", width: 1536, height: 1024, alt: SITE_NAME };

/** 페이지별 SEO 정보. 하위 페이지의 openGraph는 상위 것을 통째로 덮으므로 이미지까지 함께 넣는다. */
export function pageMetadata(title: string): Metadata {
  return {
    title,
    description: DESCRIPTION,
    openGraph: { title, description: DESCRIPTION, siteName: SITE_NAME, type: "website", locale: "ko_KR", images: [IMAGE] },
    twitter: { card: "summary_large_image", title, description: DESCRIPTION, images: [IMAGE.url] },
  };
}
