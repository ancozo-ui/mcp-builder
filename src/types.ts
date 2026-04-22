export interface ApiParam {
  name: string;
  koreanName?: string;
  type: "string" | "number" | "boolean";
  required: boolean;
  description: string;
  example?: string;
  enumValues?: string[];
}

export interface ApiEndpoint {
  suggestedToolName: string;
  description: string;
  httpMethod: "GET" | "POST";
  path: string;
  params: ApiParam[];
  responseFields: string[];
  responseFormat: "json" | "xml";
}

export interface ApiSpec {
  apiName: string;
  baseUrl: string;
  authType: "query_param" | "header" | "none";
  authParamName: string;
  authEnvVar: string;
  defaultResponseFormat: "json" | "xml";
  description: string;
  endpoints: ApiEndpoint[];
}

export interface McpToolDef {
  name: string;
  categoryTag: string;
  description: string;
  zodSchema: Record<string, string>;
  endpoint: ApiEndpoint;
  formatterHint: string;
}

export interface McpDesign {
  projectName: string;
  serverName: string;
  description: string;
  cacheStrategy: string;
  tools: McpToolDef[];
}

export interface ProjectFile {
  path: string;
  content: string;
}

export interface GeneratedProject {
  projectName: string;
  outputDir: string;
  files: ProjectFile[];
  apiSpec: ApiSpec;
  design: McpDesign;
}

export interface QaTestResult {
  status: "PASS" | "FAIL" | "SKIP";
  name: string;
  detail: string;
}

export interface QaResult {
  totalTests: number;
  passed: number;
  failed: number;
  skipped: number;
  passRate: number;
  testResults: QaTestResult[];
  failures: QaTestResult[];
}
