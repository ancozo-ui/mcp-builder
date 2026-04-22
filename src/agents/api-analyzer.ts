import { chatJson } from "../lib/claude.js";
import { fetchText } from "../lib/fetcher.js";
import type { ApiSpec } from "../types.js";

const SYSTEM = `당신은 API 문서를 분석하는 전문가입니다.
HTML, JSON(OpenAPI/Swagger), 마크다운 등 어떤 형식의 API 문서도 분석합니다.
반드시 JSON만 응답하세요. 마크다운 코드 블록(json)으로 감싸도 됩니다.`;

export async function analyzeApi(url: string): Promise<ApiSpec> {
  console.log(`\n🔍 [Agent 1] API 문서 분석: ${url}`);

  const docText = await fetchText(url);

  const spec = await chatJson<ApiSpec>(
    SYSTEM,
    `다음 API 문서를 분석하여 아래 형식의 JSON을 반환하세요.

문서 내용:
\`\`\`
${docText}
\`\`\`

반환 형식:
{
  "apiName": "API 서비스명",
  "baseUrl": "https://...",
  "authType": "query_param",
  "authParamName": "serviceKey",
  "authEnvVar": "MY_SERVICE_API_KEY",
  "defaultResponseFormat": "json",
  "description": "한 줄 설명",
  "endpoints": [
    {
      "suggestedToolName": "search_items",
      "description": "아이템 검색",
      "httpMethod": "GET",
      "path": "/getItems",
      "responseFormat": "json",
      "params": [
        {
          "name": "keyword",
          "koreanName": "검색어",
          "type": "string",
          "required": true,
          "description": "검색 키워드",
          "example": "테스트"
        },
        {
          "name": "pageNo",
          "koreanName": "페이지번호",
          "type": "number",
          "required": false,
          "description": "페이지 번호 (기본: 1)",
          "example": "1"
        }
      ],
      "responseFields": ["itemId", "itemName", "price", "regDt"]
    }
  ]
}

규칙:
- suggestedToolName: 동사_명사 snake_case (search_items, get_item_detail, list_categories)
- authEnvVar: 서비스명_API_KEY 형태 대문자 (NARA_API_KEY, ONBID_API_KEY)
- authType: 쿼리 파라미터로 키 전달 시 "query_param", HTTP 헤더 시 "header"
- 문서에 있는 모든 엔드포인트를 빠짐없이 추출`,
    { maxTokens: 4096, cacheSystem: true }
  );

  console.log(`  ✅ 엔드포인트 ${spec.endpoints.length}개 발견`);
  spec.endpoints.forEach((e) => console.log(`     - ${e.suggestedToolName}: ${e.description}`));

  return spec;
}
