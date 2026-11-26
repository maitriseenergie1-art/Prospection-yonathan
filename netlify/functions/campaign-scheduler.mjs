export default async () => {
  const origin = process.env.URL;
  const token = process.env.MCP_TOKEN;
  if (!origin || !token) {
    console.log("Campaign scheduler is not configured");
    return;
  }
  const response = await fetch(`${origin}/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "run_due_campaign", arguments: {} } }),
  });
  const result = await response.json();
  if (!response.ok || result.result?.isError) throw new Error("Campaign scheduler failed");
  console.log("Campaign scheduler checked due email");
};
export const config = { schedule: "*/5 * * * *" };
