import type { NextConfig } from 'next';

// The frontend has no database access. It only calls the API at NEXT_PUBLIC_API_URL.
const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Docker image (deploy): a self-contained server in .next/standalone.
  output: 'standalone',
  // No floating development badge ("1 Issue") over the pages.
  devIndicators: false,
  // Dev only: lets the page load its scripts when opened as 127.0.0.1 instead of localhost.
  allowedDevOrigins: ['127.0.0.1'],
};

export default nextConfig;
