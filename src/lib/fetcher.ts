export async function fetchText(url: string, maxBytes = 120_000): Promise<string> {
  const res = await fetch(url, {
    headers: { "User-Agent": "mcp-builder/1.0 (API documentation fetcher)" },
    signal: AbortSignal.timeout(20_000),
  });

  if (!res.ok) {
    throw new Error(`URL 가져오기 실패 (${res.status}): ${url}`);
  }

  const text = await res.text();
  if (text.length > maxBytes) {
    console.log(`  ⚠️  문서 크기 ${Math.round(text.length / 1024)}KB → ${Math.round(maxBytes / 1024)}KB로 자름`);
  }
  return text.slice(0, maxBytes);
}
