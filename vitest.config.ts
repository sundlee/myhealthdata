import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.{ts,tsx}"],
    // Vercel 빌드는 NODE_ENV=production이다. 그 값이면 React에 테스트용 act가 없다.
    env: { NODE_ENV: "test" },
  },
});
