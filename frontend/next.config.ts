import type { NextConfig } from "next";

const allowedDevOrigins = process.env.ALLOWED_DEV_ORIGINS
  ? process.env.ALLOWED_DEV_ORIGINS.split(",").map((origin) => origin.trim()).filter(Boolean)
  : ["localhost", "127.0.0.1"];

const nextConfig: NextConfig = {
  allowedDevOrigins,
  skipTrailingSlashRedirect: true,
  turbopack: {},
  experimental: {
    // proxy.ts буферизует тело запроса; лимит по умолчанию (10 МБ) молча обрезал бы
    // загрузку карт (до 20 МБ) и импорт JSON с картинками
    proxyClientMaxBodySize: "100mb",
  },
};

export default nextConfig;
