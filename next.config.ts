import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Prevents Turbopack from bundling web-push into the server chunk.
  // The module is required at runtime via Node.js require(), avoiding
  // module-level evaluation during the build's page-data collection phase.
  // @react-pdf/renderer (visit report PDF, Fase 13) is loaded the same way, so the
  // route runs the module exactly as the unit test does.
  serverExternalPackages: ["web-push", "@react-pdf/renderer"],
};

export default nextConfig;
