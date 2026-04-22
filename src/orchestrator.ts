import path from "path";
import { analyzeApi } from "./agents/api-analyzer.js";
import { designMcp } from "./agents/mcp-designer.js";
import { generateCode, refineCode } from "./agents/code-generator.js";
import { runQaAgent } from "./agents/qa-agent.js";
import { writeProjectFiles, writeJson } from "./lib/file-writer.js";
import type { GeneratedProject } from "./types.js";

const MAX_REFINE_ATTEMPTS = 2;

export async function buildMcp(
  apiUrl: string,
  outputBase: string,
  apiKeyEnv = ""
): Promise<GeneratedProject> {
  console.log("\n🚀 MCP 빌더 시작");
  console.log(`   API URL   : ${apiUrl}`);
  console.log(`   출력 경로 : ${outputBase}`);
  console.log(`   API 키    : ${apiKeyEnv ? `✓ (${apiKeyEnv.split("=")[0]})` : "✗ 미설정"}`);
  console.log("═".repeat(60));

  // ── Step 1: API 문서 분석 ───────────────────────────────────────────────────
  const spec = await analyzeApi(apiUrl);

  // ── Step 2: MCP 설계 ───────────────────────────────────────────────────────
  const design = await designMcp(spec);

  const outputDir = path.join(outputBase, design.projectName);

  // ── Step 3: 코드 생성 ──────────────────────────────────────────────────────
  let files = await generateCode(spec, design);

  console.log(`\n📝 파일 기록 중: ${outputDir}`);
  await writeProjectFiles(outputDir, files);

  // api-spec.json 저장 (QA 에이전트가 활용)
  await writeJson(path.join(outputDir, "api-spec.json"), spec);
  console.log(`  📄 api-spec.json (QA용 메타데이터)`);

  // ── Step 4: QA 검증 + 수정 루프 ───────────────────────────────────────────
  let qaResult = await runQaAgent(outputDir, apiKeyEnv, spec);

  let attempt = 0;
  while (qaResult.failed > 0 && attempt < MAX_REFINE_ATTEMPTS) {
    attempt++;
    console.log(
      `\n🔄 QA 실패 ${qaResult.failed}건 — 코드 수정 시도 ${attempt}/${MAX_REFINE_ATTEMPTS}`
    );

    files = await refineCode(files, qaResult.failures);
    await writeProjectFiles(outputDir, files);
    qaResult = await runQaAgent(outputDir, apiKeyEnv, spec);
  }

  // ── 완료 ───────────────────────────────────────────────────────────────────
  console.log("\n" + "═".repeat(60));
  if (qaResult.failed === 0) {
    console.log("✅ MCP 서버 생성 완료!");
  } else {
    console.log(`⚠️  MCP 서버 생성 완료 (QA 실패 ${qaResult.failed}건 남음)`);
  }
  console.log(`   경로 : ${outputDir}`);
  console.log(`   툴   : ${design.tools.map((t) => t.name).join(", ")}`);
  console.log(`   통과율: ${Math.round(qaResult.passRate * 100)}%`);
  console.log("\n실행 방법:");
  console.log(`  cd ${outputDir}`);
  console.log(`  npm install`);
  console.log(`  ${spec.authEnvVar}=<키> npx tsx src/index.ts`);

  return { projectName: design.projectName, outputDir, files, apiSpec: spec, design };
}
