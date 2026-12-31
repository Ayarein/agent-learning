export interface FetchedWebpage {
  url: string;
  title: string;
  content: string;
  char_count: number;
  excerpt: string;
}

export async function fetchPublicWebpage(url: string): Promise<FetchedWebpage> {
  const resp = await fetch("/api/web/fetch", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url }),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error(err.detail || `HTTP ${resp.status}`);
  }
  return resp.json();
}
