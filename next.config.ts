import type { NextConfig } from "next";
import { securityHeaders } from "./src/lib/security/headers";

const nextConfig: NextConfig = {
  // Prevents Turbopack from bundling web-push into the server chunk.
  // The module is required at runtime via Node.js require(), avoiding
  // module-level evaluation during the build's page-data collection phase.
  // @react-pdf/renderer (visit report PDF, Fase 13) is loaded the same way, so the
  // route runs the module exactly as the unit test does.
  serverExternalPackages: ["web-push", "@react-pdf/renderer"],
  experimental: {
    // Going back to a tab seen in the last 30 s is instant (default: 0, always
    // waits for the server). In memory only. Server Actions with revalidatePath
    // and router.refresh() clear it: every mutation must use one of them.
    staleTimes: { dynamic: 30 },
  },
  poweredByHeader: false,
  async headers() {
    const headers = securityHeaders({
      supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
      dev: process.env.NODE_ENV !== "production",
    });
    return [{ source: "/:path*", headers }];
  },
};

export default nextConfig;
