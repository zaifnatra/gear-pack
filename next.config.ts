import { assetBaseUrl } from "./src/lib/public-assets";
import type { NextConfig } from "next";

const assetBase = assetBaseUrl();
const assetUrl = assetBase ? new URL(assetBase) : null;

const nextConfig: NextConfig = {
  reactCompiler: true,
  // File signature detection loads optional parsers dynamically in Node.
  serverExternalPackages: ["file-type"],
  images: {
    remotePatterns: [
      ...(assetUrl
        ? [
            {
              protocol: "https" as const,
              hostname: assetUrl.hostname,
              port: assetUrl.port,
              pathname: `${assetUrl.pathname.replace(/\/$/, "")}/**`,
              search: "",
            },
          ]
        : []),
      {
        protocol: "https",
        hostname: "**.supabase.co",
      },
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
    ],
  },
};

export default nextConfig;
