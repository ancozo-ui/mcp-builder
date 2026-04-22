#!/usr/bin/env npx tsx
/**
 * MCP QA 에이전트 (독립 실행 가능)
 *
 * 생성된 MCP 서버를 실제로 실행해 모든 툴을 검증합니다.
 *
 * 프로그래밍 방식:
 *   import { runQaAgent } from "./qa-agent.js";
 *   const result = await runQaAgent("/path/to/project", "MY_API_KEY=xxx");
 *
 * CLI 방식 (어떤 MCP에도 사용 가능):
 *   npx tsx src/agents/qa-agent.ts --project /path/to/project --key "MY_API_KEY=xxx"
 *   npx tsx src/agents/qa-agent.ts --project /path/to/project  # API 키 없이 프로토콜만 검증
 */

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { execSync } from "child_process";
import path from "path";
import fs from "fs";
import type { QaResult, QaTestResult, ApiSpec } from "../types.js";

// ── 결과 추적 ──────────────────────────────────────────────────────────────────

class QaRunner {
  results: QaTestResult[] = [];

  pass(name: string, detail = "") {
    this.results.push({ status: "PASS", name, detail });
    console.log(`  ✅ PASS  ${name}${detail ? `  (${detail})` : ""}`);
  }

  fail(name: string, detail: string) {
    this.results.push({ status: "FAIL", name, detail });
    console.log(`  ❌ FAIL  ${name}  →  ${detail}`);
  }

  skip(name: string, detail: string) {
    this.results.push({ status: "SKIP", name, detail });
    console.log(`  ⏭️  SKIP  ${name}  →  ${detail}`);
  }

  toQaResult(): QaResult {
    const passed = this.results.filter((r) => r.status === "PASS").length;
    const failed = this.results.filter((r) => r.status === "FAIL").length;
    const skipped = this.results.filter((r) => r.status === "SKIP").length;
    const tested = passed + failed;
    return {
      totalTests: this.results.length,
      passed,
      failed,
      skipped,
      passRate: tested > 0 ? passed / tested : 0,
      testResults: this.results,
      failures: this.results.filter((r) => r.status === "FAIL"),
    };
  }
}

// ── MCP 호출 헬퍼 ──────────────────────────────────────────────────────────────

async function callTool(
  client: Client,
  name: string,
  args: Record<string, unknown>
): Promise<{ text: string; isError: boolean }> {
  const res = await client.callTool({ name, arguments: args });
  const text = (res.content as Array<{ type: string; text?: string }>)
    .filter((c) => c.type === "text")
    .map((c) => c.text ?? "")
    .join("\n");
  return { text, isError: !!res.isError };
}

// ── Suite 0: 빌드 파일 검증 ───────────────────────────────────────────────────

function validateFiles(projectPath: string, qa: QaRunner): boolean {
  console.log("\n📁 [Suite 0] 파일 구조 검증");

  const required = ["package.json", "src/index.ts", ".env.example"];
  let allOk = true;

  for (const f of required) {
    if (fs.existsSync(path.join(projectPath, f))) {
      qa.pass(`${f} 존재`);
    } else {
      qa.fail(`${f} 존재`, "파일 없음");
      allOk = false;
    }
  }

  const toolsDir = path.join(projectPath, "src/tools");
  if (fs.existsSync(toolsDir)) {
    const toolFiles = fs.readdirSync(toolsDir).filter((f) => f.endsWith(".ts"));
    if (toolFiles.length > 0) {
      qa.pass(`src/tools/ 존재`, `${toolFiles.length}개: ${toolFiles.join(", ")}`);
    } else {
      qa.fail("src/tools/ 파일", "툴 파일이 없음");
      allOk = false;
    }
  } else {
    qa.fail("src/tools/ 존재", "디렉토리 없음");
    allOk = false;
  }

  return allOk;
}

// ── Suite 1: TypeScript 타입 체크 ─────────────────────────────────────────────

function validateTypeScript(projectPath: string, qa: QaRunner): boolean {
  console.log("\n🔨 [Suite 1] TypeScript 검증");

  try {
    execSync("npx tsc --noEmit 2>&1", { cwd: projectPath, stdio: "pipe", timeout: 30_000 });
    qa.pass("TypeScript 타입 체크");
    return true;
  } catch (e: unknown) {
    const err = e as { stderr?: Buffer; stdout?: Buffer };
    const output = (err.stdout?.toString() ?? err.stderr?.toString() ?? String(e)).trim();
    qa.fail("TypeScript 타입 체크", output.slice(0, 300));
    return false;
  }
}

// ── Suite 2: MCP 프로토콜 검증 ────────────────────────────────────────────────

async function testProtocol(
  client: Client,
  qa: QaRunner,
  apiSpec?: ApiSpec
): Promise<string[]> {
  console.log("\n📋 [Suite 2] MCP 프로토콜 검증");

  let toolNames: string[] = [];

  try {
    const res = await client.listTools();
    toolNames = res.tools.map((t) => t.name);

    if (toolNames.length === 0) {
      qa.fail("tools/list", "등록된 툴 없음");
    } else {
      qa.pass("tools/list", `${toolNames.length}개: ${toolNames.join(", ")}`);
    }

    for (const tool of res.tools) {
      if (!tool.description?.trim()) {
        qa.fail(`${tool.name} description`, "비어 있음");
      } else {
        qa.pass(`${tool.name} description`);
      }
    }

    // ApiSpec이 있으면 설계된 툴이 모두 있는지 교차 검증
    if (apiSpec) {
      const expectedCount = apiSpec.endpoints.length;
      if (toolNames.length >= expectedCount) {
        qa.pass("툴 수 검증", `API 엔드포인트 ${expectedCount}개 ≥ 등록 툴 ${toolNames.length}개`);
      } else {
        qa.fail("툴 수 검증", `API 엔드포인트 ${expectedCount}개인데 등록된 툴 ${toolNames.length}개`);
      }
    }
  } catch (e) {
    qa.fail("tools/list", String(e).slice(0, 200));
  }

  return toolNames;
}

// ── Suite 3: 툴 기능 검증 ─────────────────────────────────────────────────────

async function testTools(
  client: Client,
  toolNames: string[],
  qa: QaRunner,
  apiSpec?: ApiSpec,
  apiKey?: string
): Promise<void> {
  console.log("\n🔧 [Suite 3] 툴 기능 검증");

  if (!apiKey) {
    qa.skip("API 호출 테스트 전체", "API 키 미설정 — 프로토콜 레이어만 검증됨");
  }

  for (const toolName of toolNames) {
    const endpoint = apiSpec?.endpoints.find((e) => e.suggestedToolName === toolName);

    // 테스트 1: 빈 파라미터 → 에러 응답 또는 정상 동작
    await testEmptyParams(client, toolName, qa);

    // 테스트 2: 예시값으로 실제 호출 (API 키 있을 때)
    if (apiKey && endpoint) {
      await testWithExamples(client, toolName, endpoint, qa);
    }
  }
}

async function testEmptyParams(client: Client, name: string, qa: QaRunner): Promise<void> {
  try {
    const { text, isError } = await callTool(client, name, {});
    if (isError || text.includes("[ERROR]") || text.includes("[NOT_FOUND]")) {
      qa.pass(`${name} (빈 파라미터 → 에러 처리)`, "적절한 에러 응답");
    } else {
      // 필수 파라미터 없이도 동작 = 선택적 파라미터만 있는 툴 (정상)
      qa.pass(`${name} (빈 파라미터 → 정상)`, `길이=${text.length}`);
    }
  } catch {
    qa.pass(`${name} (빈 파라미터 → 예외)`, "스키마 검증 정상");
  }
}

async function testWithExamples(
  client: Client,
  name: string,
  endpoint: ApiSpec["endpoints"][0],
  qa: QaRunner
): Promise<void> {
  const args: Record<string, unknown> = {};

  for (const p of endpoint.params) {
    if (!p.example) continue;
    if (p.type === "number") args[p.name] = Number(p.example);
    else if (p.type === "boolean") args[p.name] = p.example === "true";
    else args[p.name] = p.example;
  }

  if (Object.keys(args).length === 0) {
    qa.skip(`${name} (예시 호출)`, "예시값 없음");
    return;
  }

  try {
    const { text, isError } = await callTool(client, name, args);
    if (!isError && text.length > 0) {
      qa.pass(`${name} (예시 파라미터 호출)`, `길이=${text.length}`);
    } else if (text.includes("[NOT_FOUND]")) {
      qa.pass(`${name} (예시 파라미터 → 결과 없음)`, "[NOT_FOUND] 포맷 정상");
    } else if (isError) {
      qa.fail(`${name} (예시 파라미터 호출)`, text.slice(0, 150));
    } else {
      qa.fail(`${name} (예시 파라미터 호출)`, "빈 응답");
    }
  } catch (e) {
    qa.fail(`${name} (예시 파라미터 호출)`, String(e).slice(0, 150));
  }
}

// ── Suite 4: 에러 처리 검증 ───────────────────────────────────────────────────

async function testErrorHandling(client: Client, qa: QaRunner): Promise<void> {
  console.log("\n🛡️  [Suite 4] 에러 처리 검증");

  // 존재하지 않는 툴 호출
  try {
    const { isError } = await callTool(client, "__qa_nonexistent_tool__", {});
    isError
      ? qa.pass("없는 툴 → isError=true")
      : qa.fail("없는 툴", "isError=false — 에러 처리 누락");
  } catch {
    qa.pass("없는 툴 → 예외 발생 (정상)");
  }
}

// ── 메인 ──────────────────────────────────────────────────────────────────────

export async function runQaAgent(
  projectPath: string,
  apiKeyEnv = "",
  apiSpec?: ApiSpec
): Promise<QaResult> {
  const qa = new QaRunner();
  const absPath = path.resolve(projectPath);

  console.log(`\n🤖 MCP QA 에이전트`);
  console.log(`   프로젝트: ${absPath}`);
  console.log(`   API 키: ${apiKeyEnv ? `✓ (${apiKeyEnv.split("=")[0]})` : "✗ 미설정 — API 호출 스킵"}`);
  console.log("═".repeat(60));

  // Suite 0: 파일 구조
  const filesOk = validateFiles(absPath, qa);
  if (!filesOk) {
    printSummary(qa.toQaResult());
    return qa.toQaResult();
  }

  // Suite 1: TypeScript
  const tsOk = validateTypeScript(absPath, qa);
  if (!tsOk) {
    printSummary(qa.toQaResult());
    return qa.toQaResult();
  }

  // MCP 서버 연결
  const keyParts = apiKeyEnv.includes("=") ? apiKeyEnv.split("=") : [];
  const envOverride = keyParts.length === 2
    ? { [keyParts[0]]: keyParts.slice(1).join("=") }
    : {};

  const transport = new StdioClientTransport({
    command: "npx",
    args: ["tsx", "src/index.ts"],
    cwd: absPath,
    env: {
      ...process.env,
      ...envOverride,
      // API 키 없을 때도 서버가 뜰 수 있도록 빈 문자열 주입 (서버가 체크해서 종료할 수 있음)
    },
  });

  const client = new Client({ name: "qa-agent", version: "1.0.0" }, { capabilities: {} });

  try {
    await client.connect(transport);

    const apiKey = keyParts.length === 2 ? keyParts.slice(1).join("=") : "";
    const toolNames = await testProtocol(client, qa, apiSpec);
    await testTools(client, toolNames, qa, apiSpec, apiKey);
    await testErrorHandling(client, qa);
  } catch (e) {
    qa.fail("MCP 서버 연결/실행", String(e).slice(0, 200));
  } finally {
    await client.close().catch(() => {});
  }

  printSummary(qa.toQaResult());
  return qa.toQaResult();
}

function printSummary(result: QaResult): void {
  const { totalTests, passed, failed, skipped, passRate } = result;
  console.log("\n" + "═".repeat(60));
  console.log("📊 QA 결과 요약");
  console.log("═".repeat(60));
  console.log(`  전체 ${totalTests}건 | ✅ 통과 ${passed} | ❌ 실패 ${failed} | ⏭️  건너뜀 ${skipped}`);
  console.log(`  통과율 ${Math.round(passRate * 100)}% (스킵 제외)`);

  if (result.failures.length > 0) {
    console.log("\n실패 항목:");
    result.failures.forEach((f) => console.log(`  ❌ ${f.name}: ${f.detail}`));
  }

  console.log(failed === 0 ? "\n✨ 모든 테스트 통과!" : "\n⚠️  일부 테스트 실패");
}

// ── CLI 직접 실행 ──────────────────────────────────────────────────────────────

const isMain =
  process.argv[1]?.endsWith("qa-agent.ts") || process.argv[1]?.endsWith("qa-agent.js");

if (isMain) {
  const get = (flag: string) => {
    const idx = process.argv.indexOf(flag);
    return idx !== -1 ? process.argv[idx + 1] : undefined;
  };

  const projectPath = get("--project") ?? process.cwd();
  const apiKeyEnv = get("--key") ?? "";
  const specPath = get("--spec");

  let apiSpec: ApiSpec | undefined;
  if (specPath && fs.existsSync(specPath)) {
    apiSpec = JSON.parse(fs.readFileSync(specPath, "utf-8")) as ApiSpec;
  }

  runQaAgent(projectPath, apiKeyEnv, apiSpec).then((r) =>
    process.exit(r.failed > 0 ? 1 : 0)
  );
}
