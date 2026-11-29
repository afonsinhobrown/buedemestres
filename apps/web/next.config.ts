import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // As apps v1 ficaram com localização fixa e layouts antigos. Qualquer link antigo
  // deve cair nas v2, que pedem GPS actual e permitem corrigir a morada.
  async redirects() {
    return [
      { source: '/apps/cliente', destination: '/apps/cliente-v2', permanent: false },
      { source: '/apps/cliente/:path*', destination: '/apps/cliente-v2/:path*', permanent: false },
      { source: '/apps/pro', destination: '/apps/pro-v2', permanent: false },
      { source: '/apps/pro/:path*', destination: '/apps/pro-v2/:path*', permanent: false },
    ];
  },
  async rewrites() {
    return [
      {
        source: '/apps/pro/:path((?!_expo|.*\\..*).*)',
        destination: '/apps/pro/index.html',
      },
      {
        source: '/apps/cliente/:path((?!_expo|.*\\..*).*)',
        destination: '/apps/cliente/index.html',
      },
      {
        source: '/apps/pro-v2',
        destination: '/apps/pro-v2/index.html',
      },
      {
        source: '/apps/pro-v2/:path((?!_expo|.*\\..*).*)',
        destination: '/apps/pro-v2/index.html',
      },
      {
        source: '/apps/cliente-v2',
        destination: '/apps/cliente-v2/index.html',
      },
      {
        source: '/apps/cliente-v2/:path((?!_expo|.*\\..*).*)',
        destination: '/apps/cliente-v2/index.html',
      },
    ];
  },
};

export default nextConfig;
