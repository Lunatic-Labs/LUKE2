import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  images: {
    // The kiosk loads every image from localhost, so resizing saves no
    // bandwidth, only CPU on the kiosk's Celeron. The optimizer would also
    // need to write its cache to .next/cache, which the Ubuntu web service
    // can't (the release is root-owned and ProtectHome=read-only).
    unoptimized: true,
  },
};

export default nextConfig;
