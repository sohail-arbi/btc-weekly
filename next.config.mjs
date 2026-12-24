/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  cacheComponents: true,
  partialPrefetching: true,
  async redirects() {
    return [{ source: '/analog', destination: '/', permanent: true }];
  },
};

export default nextConfig;
