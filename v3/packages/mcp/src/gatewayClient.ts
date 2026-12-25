import type { DazzleToolName } from "@dazzle/shared";

export type GatewayConfig = { siteUrl: string; apiKey: string; actorEmail?: string };
export type GatewayResult = { ok: true; result: unknown } | { ok: false; error: string };

export function gatewayConfigFromEnv(env: NodeJS.ProcessEnv = process.env): GatewayConfig {
  const siteUrl = env.DAZZLE_CONVEX_SITE_URL?.trim();
  const apiKey = env.DAZZLE_MCP_API_KEY?.trim();
  if (!siteUrl || !apiKey) throw new Error("Set DAZZLE_CONVEX_SITE_URL and DAZZLE_MCP_API_KEY to start Dazzle MCP.");
  return { siteUrl, apiKey, actorEmail: env.DAZZLE_MCP_ACTOR_EMAIL?.trim() || undefined };
}

export function createGatewayClient(config: GatewayConfig, fetcher: typeof fetch = fetch) {
  let url: URL;
  try { url = new URL(config.siteUrl); } catch { throw new Error("DAZZLE_CONVEX_SITE_URL must be an HTTPS origin."); }
  if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("DAZZLE_CONVEX_SITE_URL must be an HTTPS origin.");
  }
  const endpoint = new URL("/api/mcp/call", url);
  return async (tool: DazzleToolName, args: Record<string, unknown>, signal?: AbortSignal): Promise<GatewayResult> => {
    try {
      const timeout = AbortSignal.timeout(60_000);
      const response = await fetcher(endpoint, {
        method: "POST", redirect: "error", signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.apiKey}`,
          ...(config.actorEmail ? { "X-Dazzle-Actor-Email": config.actorEmail } : {}) },
        body: JSON.stringify({ tool, args }),
      });
      const payload = await response.json();
      if (response.ok && payload?.ok === true && Object.hasOwn(payload, "result")) return { ok: true, result: payload.result };
      if (payload?.ok === false && typeof payload.error === "string" && payload.error.length <= 300) return { ok: false, error: payload.error };
      return { ok: false, error: `The Dazzle gateway returned an unexpected response (HTTP ${response.status}).` };
    } catch {
      return { ok: false, error: "The Dazzle gateway could not be reached or returned invalid JSON." };
    }
  };
}
