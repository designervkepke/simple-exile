import type { NextConfig } from 'next';

const config: NextConfig = {
  output: 'export',   // static files in out/, served by Cloudflare
  devIndicators: false,
  // Otherwise Next may take a parent folder for the project root
  turbopack: { root: import.meta.dirname },
};

export default config;
