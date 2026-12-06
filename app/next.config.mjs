/** @type {import('next').NextConfig} */

// Basic browser protections for every page:
//  - no other site may show the app inside a frame (stops click-jacking)
//  - the browser must not guess file types, plugins and <base> tricks are off
//  - other sites are not told which screen the user came from
//  - the camera is allowed only for this app (bill photos); microphone and location are off
//  - HTTPS only, once the browser has seen the site over HTTPS
const securityHeaders = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'" },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
]

const nextConfig = {
  reactStrictMode: true,
  devIndicators: false,
  images: {
    unoptimized: true,
  },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }]
  },
}

export default nextConfig
