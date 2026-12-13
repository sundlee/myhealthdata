import type { ReactNode } from "react";

export const metadata = { title: "내 건강 데이터" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
