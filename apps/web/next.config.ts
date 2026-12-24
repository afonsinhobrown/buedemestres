import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // OCR do BI no servidor: o tesseract.js usa worker_threads e ficheiros próprios,
  // por isso fica fora do bundle e é incluído à parte no tracing da função.
  serverExternalPackages: ['tesseract.js'],
  outputFileTracingIncludes: {
    '/api/kyc/ocr': [
      '../../node_modules/tesseract.js/src/**/*',
      '../../node_modules/tesseract.js/package.json',
      '../../node_modules/tesseract.js-core/index.js',
      '../../node_modules/tesseract.js-core/package.json',
      '../../node_modules/tesseract.js-core/tesseract-core.js',
      '../../node_modules/tesseract.js-core/tesseract-core.wasm',
      '../../node_modules/tesseract.js-core/tesseract-core-lstm.js',
      '../../node_modules/tesseract.js-core/tesseract-core-lstm.wasm',
      '../../node_modules/tesseract.js-core/tesseract-core-simd.js',
      '../../node_modules/tesseract.js-core/tesseract-core-simd.wasm',
      '../../node_modules/tesseract.js-core/tesseract-core-simd-lstm.js',
      '../../node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm',
      '../../node_modules/tesseract.js-core/tesseract-core-relaxedsimd.js',
      '../../node_modules/tesseract.js-core/tesseract-core-relaxedsimd.wasm',
      '../../node_modules/tesseract.js-core/tesseract-core-relaxedsimd-lstm.js',
      '../../node_modules/tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm',
      '../../node_modules/@tesseract.js-data/por/4.0.0/por.traineddata.gz',
      '../../node_modules/bmp-js/**/*',
      '../../node_modules/zlibjs/**/*',
      '../../node_modules/wasm-feature-detect/**/*',
      '../../node_modules/idb-keyval/**/*',
    ],
  },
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
  // O âmbito das apps não termina em "/" (o Next remove a barra), por isso o
  // service worker precisa de autorização explícita para o cobrir.
  async headers() {
    return ['cliente-v2', 'pro-v2'].map((app) => ({
      source: `/apps/${app}/sw.js`,
      headers: [
        { key: 'Service-Worker-Allowed', value: `/apps/${app}` },
        { key: 'Cache-Control', value: 'no-cache' },
      ],
    }));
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
