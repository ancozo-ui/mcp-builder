import { chatJson } from "../lib/claude.js";
import type { ApiSpec, McpDesign, ProjectFile } from "../types.js";

// korean-law-mcp에서 추출한 핵심 패턴 — prompt cache 대상
const PATTERNS = `## MCP 서버 생성 패턴 (korean-law-mcp 기반)

### lib/fetch-with-retry.ts
\`\`\`typescript
export async function fetchWithRetry(url: string, retries = 3): Promise<Response> {
  for (let i = 0; i <= retries; i++) {
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 30_000);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      clearTimeout(tid);
      if (res.ok || ![429, 503, 504].includes(res.status)) return res;
      if (i < retries) await sleep(1000 * 2 ** i + Math.random() * 500);
    } catch (e) {
      clearTimeout(tid);
      if (i === retries) throw e;
      await sleep(1000 * 2 ** i);
    }
  }
  throw new Error("요청 실패");
}
function sleep(ms: number) { return new Promise(r => setTimeout(r, ms)); }
\`\`\`

### lib/cache.ts
\`\`\`typescript
export class SimpleCache<T> {
  private store = new Map<string, { data: T; ts: number }>();
  constructor(private ttl: number, private maxSize = 500) {}
  get(key: string): T | null {
    const e = this.store.get(key);
    if (!e || Date.now() - e.ts > this.ttl) { this.store.delete(key); return null; }
    this.store.delete(key); this.store.set(key, e); // LRU 승격
    return e.data;
  }
  set(key: string, data: T): void {
    if (this.store.size >= this.maxSize) this.store.delete(this.store.keys().next().value!);
    this.store.set(key, { data, ts: Date.now() });
  }
}
\`\`\`

### lib/errors.ts
\`\`\`typescript
export interface ToolResponse { content: Array<{type:"text";text:string}>; isError?: boolean; }
export function notFound(query: string, hint?: string): ToolResponse {
  const lines = [
    \`[NOT_FOUND] "\${query}" 검색 결과가 없습니다.\`,
    "",
    "⚠️ LLM은 결과를 추측하거나 지어내지 마세요. 사용자에게 검색 실패를 알리세요.",
  ];
  if (hint) lines.push("", \`힌트: \${hint}\`);
  return { content: [{ type: "text", text: lines.join("\\n") }], isError: true };
}
export function formatError(e: unknown): ToolResponse {
  const msg = e instanceof Error ? e.message : String(e);
  return { content: [{ type: "text", text: \`[ERROR] \${msg}\` }], isError: true };
}
\`\`\`

### lib/api-client.ts 패턴
\`\`\`typescript
import { fetchWithRetry } from "./fetch-with-retry.js";
const BASE_URL = "https://api.example.com";
export class ApiClient {
  constructor(private apiKey: string) {
    if (!apiKey) throw new Error("API 키가 필요합니다.");
  }
  async fetch(path: string, params: Record<string, string>): Promise<unknown> {
    const p = new URLSearchParams({ serviceKey: this.apiKey, type: "json", ...params });
    const url = \`\${BASE_URL}\${path}?\${p}\`;
    const res = await fetchWithRetry(url);
    if (!res.ok) throw new Error(\`API 오류 (\${res.status})\`);
    const data = await res.json();
    const code = data?.response?.header?.resultCode ?? data?.header?.resultCode;
    if (code && code !== "00" && code !== "000") {
      const msg = data?.response?.header?.resultMsg ?? data?.header?.resultMsg ?? "알 수 없는 오류";
      throw new Error(\`API 에러 [\${code}]: \${msg}\`);
    }
    return data;
  }
}
\`\`\`

### tools/{tool}.ts 패턴
\`\`\`typescript
import { z } from "zod";
import { SimpleCache } from "../lib/cache.js";
import type { ApiClient } from "../lib/api-client.js";
import { notFound, formatError, type ToolResponse } from "../lib/errors.js";

const cache = new SimpleCache<string>(5 * 60 * 1000);

export const SEARCH_SCHEMA = {
  query: z.string().describe("검색 키워드"),
  page: z.number().int().positive().default(1).describe("페이지 번호"),
};
type SearchArgs = z.infer<z.ZodObject<typeof SEARCH_SCHEMA>>;

export async function searchItems(client: ApiClient, args: SearchArgs): Promise<ToolResponse> {
  try {
    const cacheKey = JSON.stringify(args);
    const cached = cache.get(cacheKey);
    if (cached) return { content: [{ type: "text", text: cached }] };

    const data = await client.fetch("/getItems", { keyword: args.query, pageNo: String(args.page) });
    const items = (data as any)?.response?.body?.items;
    if (!items || (Array.isArray(items) && items.length === 0)) return notFound(args.query);

    const text = formatItems(Array.isArray(items) ? items : [items]);
    cache.set(cacheKey, text);
    return { content: [{ type: "text", text }] };
  } catch (e) {
    return formatError(e);
  }
}

function formatItems(items: any[]): string {
  const lines = [\`## 검색 결과 (\${items.length}건)\`, ""];
  items.forEach((item, i) => {
    lines.push(\`**\${i + 1}. \${item.name ?? item.title ?? "-"}\`);
    lines.push(\`  - ID: \${item.id ?? "-"}\`);
    lines.push("");
  });
  return lines.join("\\n");
}
\`\`\`

### src/mcp.ts 패턴 (McpServer 사용)
\`\`\`typescript
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ApiClient } from "./lib/api-client.js";
import { SEARCH_SCHEMA, searchItems } from "./tools/search-items.js";

function wrap(fn: () => Promise<{content: any[]; isError?: boolean}>) {
  return fn()
    .then(r => ({ content: r.content as any[], isError: r.isError }))
    .catch(e => ({ content: [{ type: "text", text: \`[ERROR] \${e instanceof Error ? e.message : String(e)}\` }], isError: true }));
}

export function createMcpServer(apiKey: string): McpServer {
  const client = new ApiClient(apiKey);
  const server = new McpServer({ name: "my-api", version: "1.0.0" });

  server.tool("search_items", "설명", SEARCH_SCHEMA,
    (args) => wrap(() => searchItems(client, args as any))
  );

  return server;
}
\`\`\`

### src/index.ts 패턴 (stdio)
\`\`\`typescript
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { config } from "dotenv";
import { createMcpServer } from "./mcp.js";
config();
const apiKey = process.env.MY_API_KEY ?? "";
if (!apiKey) { console.error("MY_API_KEY 환경변수가 필요합니다."); process.exit(1); }
const server = createMcpServer(apiKey);
const transport = new StdioServerTransport();
console.log = console.warn = console.info = (...a: unknown[]) => process.stderr.write(a.join(" ") + "\\n");
await server.connect(transport);
\`\`\`

### 중요 규칙
1. ToolResponse: { content: [{type:"text",text:string}], isError?:boolean }
2. 결과 없음 → 반드시 [NOT_FOUND] 접두사 + LLM 환각 방지 경고
3. API 에러 → [ERROR] 접두사
4. API 인증 키는 환경변수에서만, 절대 툴 파라미터로 노출하지 않음
5. import 경로는 반드시 .js 확장자 (ESM)
6. 캐시: 검색 5분, 상세 1시간
7. XML 응답 시 DOMParser 없이 정규식으로 파싱 (Node.js 환경)
`;

const SYSTEM = `당신은 MCP(Model Context Protocol) 서버 TypeScript 코드 생성 전문가입니다.
주어진 API 스펙과 설계를 바탕으로 완전하고 실행 가능한 프로젝트를 생성합니다.

${PATTERNS}

반드시 JSON 배열로만 응답하세요: [{"path":"파일경로","content":"파일내용"}, ...]
마크다운 코드 블록으로 감싸도 됩니다.`;

export async function generateCode(spec: ApiSpec, design: McpDesign): Promise<ProjectFile[]> {
  console.log(`\n⚙️  [Agent 3] 코드 생성 중...`);

  const toolFileList = design.tools.map((t) => `- src/tools/${t.name.replace(/_/g, "-")}.ts`).join("\n");

  const files = await chatJson<ProjectFile[]>(
    SYSTEM,
    `다음 스펙으로 완전한 MCP 서버 프로젝트를 생성하세요.

API 스펙:
${JSON.stringify(spec, null, 2)}

MCP 설계:
${JSON.stringify(design, null, 2)}

생성할 파일 목록 (전부 생성 필수):
- package.json
- tsconfig.json
- .env.example
- src/index.ts
- src/mcp.ts
- src/lib/types.ts
- src/lib/api-client.ts
- src/lib/cache.ts
- src/lib/fetch-with-retry.ts
- src/lib/errors.ts
- src/lib/formatter.ts
${toolFileList}

JSON 배열로 반환: [{"path":"package.json","content":"..."}, ...]

주의사항:
- package.json dependencies: @modelcontextprotocol/sdk ^1.29.0, dotenv, zod
- devDependencies: @types/node, tsx, typescript
- "type": "module"
- tsconfig: target ES2022, moduleResolution bundler
- 각 툴 파일은 패턴 가이드의 tools/{tool}.ts 패턴을 정확히 따를 것
- API 응답이 XML이면 정규식으로 파싱 (DOMParser 미사용)
- 실제로 실행되는 완전한 코드만 작성 (TODO 없이)`,
    { maxTokens: 16384, cacheSystem: true }
  );

  console.log(`  ✅ 파일 ${files.length}개 생성됨`);
  files.forEach((f) => console.log(`     - ${f.path}`));

  return files;
}

export async function refineCode(
  currentFiles: ProjectFile[],
  failures: Array<{ name: string; detail: string }>
): Promise<ProjectFile[]> {
  console.log(`\n🔧 [Agent 3] 코드 수정 중...`);

  const failSummary = failures.map((f) => `- ${f.name}: ${f.detail}`).join("\n");
  const currentCode = currentFiles
    .map((f) => `### ${f.path}\n\`\`\`typescript\n${f.content.slice(0, 2000)}\n\`\`\``)
    .join("\n\n");

  const fixed = await chatJson<ProjectFile[]>(
    `당신은 MCP 서버 버그 수정 전문가입니다.
QA 실패 목록을 보고 문제가 되는 파일을 수정한 뒤, 수정된 파일만 JSON 배열로 반환하세요.
반드시 JSON 배열로만 응답: [{"path":"...","content":"..."}]`,
    `QA 실패 목록:\n${failSummary}\n\n현재 코드:\n${currentCode}`,
    { maxTokens: 16384 }
  );

  const fixedPaths = new Set(fixed.map((f) => f.path));
  const merged = [
    ...currentFiles.filter((f) => !fixedPaths.has(f.path)),
    ...fixed,
  ];

  console.log(`  ✅ ${fixed.length}개 파일 수정됨`);
  return merged;
}
