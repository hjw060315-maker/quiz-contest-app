import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: {
      "@": path.resolve(__dirname, "src"),
      "server-only": path.resolve(__dirname, "tests/stubs/server-only.ts"),
    } },
  test: {
    environment: "node",
    // DB 시험은 같은 DB를 쓰므로 파일을 차례로 실행한다.
    fileParallelism: false,
    testTimeout: 30_000,
  },
});
