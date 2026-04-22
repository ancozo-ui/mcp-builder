import { chatJson } from "../lib/claude.js";
import type { ApiSpec, McpDesign } from "../types.js";

const SYSTEM = `당신은 MCP(Model Context Protocol) 서버 아키텍트입니다.
API 스펙을 보고 최적의 MCP 툴 구조를 설계합니다.

따라야 할 패턴 (korean-law-mcp 기반):
- 툴 이름: snake_case 동사_명사 (search_bids, get_bid_detail)
- 설명 형식: "[카테고리] 핵심 설명. 사용 시나리오 힌트."
- search_*와 get_*_detail 짝으로 설계 (검색 → ID 획득 → 상세 조회)
- Zod 스키마 표현: z.string(), z.number().int().positive().default(1), z.enum(["a","b"]).default("all")

반드시 JSON만 응답하세요.`;

export async function designMcp(spec: ApiSpec): Promise<McpDesign> {
  console.log(`\n🎨 [Agent 2] MCP 설계 중...`);

  const design = await chatJson<McpDesign>(
    SYSTEM,
    `다음 API 스펙으로 McpDesign JSON을 반환하세요.

API 스펙:
${JSON.stringify(spec, null, 2)}

반환 형식:
{
  "projectName": "my-api-mcp",
  "serverName": "my-api",
  "description": "MCP 서버 한 줄 설명",
  "cacheStrategy": "검색 5분, 상세 1시간, maxSize 500",
  "tools": [
    {
      "name": "search_items",
      "categoryTag": "검색",
      "description": "[검색] 아이템 키워드 검색. 상세 조회 전 ID 획득용.",
      "zodSchema": {
        "query": "z.string().describe('검색 키워드')",
        "page": "z.number().int().positive().default(1).describe('페이지 번호')",
        "limit": "z.number().int().min(1).max(20).default(10).describe('결과 수')"
      },
      "endpoint": { "suggestedToolName": "search_items", "path": "/getItems" },
      "formatterHint": "번호 목록으로 출력, ID와 이름 강조, 총 건수 표시"
    }
  ]
}

설계 원칙:
- 각 API 엔드포인트 → 각각의 MCP 툴 (1:1 매핑)
- API 인증 파라미터(serviceKey 등)는 zodSchema에 절대 포함하지 말 것 (서버 내부 처리)
- projectName: kebab-case, 서비스명 포함 (예: nara-bid-mcp)
- enum 파라미터는 z.enum([...]).default("...") 형태로 명시`,
    { maxTokens: 4096, cacheSystem: true }
  );

  console.log(`  ✅ 툴 ${design.tools.length}개 설계됨`);
  design.tools.forEach((t) => console.log(`     - ${t.name}: ${t.categoryTag}`));

  return design;
}
