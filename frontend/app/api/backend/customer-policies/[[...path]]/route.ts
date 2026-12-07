import { privatePolicyProxy } from "@/lib/private-policy-proxy";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export { privatePolicyProxy as GET, privatePolicyProxy as POST, privatePolicyProxy as DELETE };
