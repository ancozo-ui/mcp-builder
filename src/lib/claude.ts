import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

export function getModel(): string {
  return process.env.MCP_BUILDER_MODEL ?? "claude-opus-4-7";
}

export async function chat(
  systemPrompt: string,
  userMessage: string,
  opts: { maxTokens?: number; cacheSystem?: boolean } = {}
): Promise<string> {
  const response = await client.messages.create({
    model: getModel(),
    max_tokens: opts.maxTokens ?? 8192,
    system: opts.cacheSystem
      ? [{ type: "text", text: systemPrompt, cache_control: { type: "ephemeral" } }]
      : systemPrompt,
    messages: [{ role: "user", content: userMessage }],
  });

  return (response.content[0] as Anthropic.TextBlock).text;
}

export async function chatJson<T>(
  systemPrompt: string,
  userMessage: string,
  opts: { maxTokens?: number; cacheSystem?: boolean } = {}
): Promise<T> {
  const raw = await chat(systemPrompt, userMessage, opts);

  const jsonMatch =
    raw.match(/```json\s*([\s\S]*?)\s*```/) ??
    raw.match(/```\s*([\s\S]*?)\s*```/) ??
    raw.match(/(\[[\s\S]*\]|{[\s\S]*})/);

  const jsonStr = jsonMatch ? jsonMatch[1] : raw;

  try {
    return JSON.parse(jsonStr) as T;
  } catch {
    throw new Error(`JSON 파싱 실패 (모델 응답):\n${raw.slice(0, 600)}`);
  }
}
