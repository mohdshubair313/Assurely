import { privatePolicyProxy } from "@/lib/private-policy-proxy";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
async function handle(request: Request, context: { params: Promise<{ path?: string[] }> }) {
  return privatePolicyProxy(request, context, true);
}
export { handle as GET, handle as POST };
