/** @type {import('next').NextConfig} */
const { PHASE_DEVELOPMENT_SERVER } = require('next/constants')
const imageDomains = []
if (process.env.NEXT_PUBLIC_SUPABASE_URL) {
  try { imageDomains.push(new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname) } catch { /* Ignore invalid optional image host configuration. */ }
}

const nextConfig = {
  reactStrictMode: true,
  experimental: { cpus: 2 },
  images: {
    domains: imageDomains,
    formats: ['image/webp'],
    minimumCacheTTL: 86400,
  },
}

module.exports = (phase) => ({
  ...nextConfig,
  distDir: phase === PHASE_DEVELOPMENT_SERVER ? '.next-dev' : '.next',
})
