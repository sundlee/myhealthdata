import type { ReactNode } from "react";
import type { Metadata } from "next";
import { Inter, Noto_Serif_KR } from "next/font/google";
import { DESCRIPTION, SITE_NAME, SITE_URL, pageMetadata } from "../lib/seo";
import "./globals.css";

export const metadata: Metadata = {
  ...pageMetadata(SITE_NAME),
  metadataBase: new URL(SITE_URL),
  description: DESCRIPTION,
};

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
/** 제목 글꼴. 한글 글꼴은 파일이 많아 미리 읽지 않는다. */
const serifKr = Noto_Serif_KR({ weight: "500", preload: false, variable: "--font-serif-kr" });

/** 저장한 테마를 첫 그리기 전에 적용한다. 화면이 깜빡이지 않게 하기 위해서다. */
const THEME_INIT = `try{var t=localStorage.getItem("theme");if(t)document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko" className={`${inter.variable} ${serifKr.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
