import type { ReactNode } from "react";
import type { Metadata } from "next";
import { DESCRIPTION, SITE_NAME, SITE_URL, pageMetadata } from "../lib/seo";
import "./globals.css";

export const metadata: Metadata = {
  ...pageMetadata(SITE_NAME),
  metadataBase: new URL(SITE_URL),
  description: DESCRIPTION,
};

/** 저장한 테마를 첫 그리기 전에 적용한다. 화면이 깜빡이지 않게 하기 위해서다. */
const THEME_INIT = `try{var t=localStorage.getItem("theme");if(t)document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
