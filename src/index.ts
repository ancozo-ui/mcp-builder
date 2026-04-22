#!/usr/bin/env npx tsx
/**
 * MCP 빌더 CLI
 *
 * 사용법:
 *   npx tsx src/index.ts <api-docs-url> [출력경로] [API_KEY=값]
 *
 * 예시:
 *   # API 문서만 분석 (API 키 없이)
 *   npx tsx src/index.ts "https://example.com/api-docs"
 *
 *   # API 키까지 제공해 QA도 실행
 *   npx tsx src/index.ts "https://example.com/api-docs" ~/dev/generated "MY_API_KEY=abc123"
 *
 *   # 출력 경로 지정
 *   npx tsx src/index.ts "https://example.com/api-docs" ~/dev/my-mcps
 */

import { config } from "dotenv";
import path from "path";
import { buildMcp } from "./orchestrator.js";

config();

const [, , apiUrl, outputArg, apiKeyEnv] = process.argv;

if (!apiUrl) {
  console.error("사용법: npx tsx src/index.ts <api-docs-url> [출력경로] [API_KEY=값]");
  process.exit(1);
}

if (!process.env.ANTHROPIC_API_KEY) {
  console.error("ANTHROPIC_API_KEY 환경변수가 필요합니다. (.env 파일 또는 환경변수로 설정)");
  process.exit(1);
}

const outputBase = outputArg
  ? path.resolve(outputArg)
  : path.join(process.cwd(), "generated");

await buildMcp(apiUrl, outputBase, apiKeyEnv ?? "").catch((e) => {
  console.error("\n❌ 빌더 오류:", e instanceof Error ? e.message : String(e));
  process.exit(1);
});
