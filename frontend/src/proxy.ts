import { createHash, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

const digest = (value: string) => createHash("sha256").update(value).digest();

/** Basic Auth на весь сайт, включая /api/*. Без переменных BASIC_AUTH_* защита выключена. */
export function proxy(req: NextRequest) {
  const user = process.env.BASIC_AUTH_USER;
  const password = process.env.BASIC_AUTH_PASSWORD;
  if (!user || !password) return NextResponse.next();

  const [scheme, encoded = ""] = (req.headers.get("authorization") ?? "").split(" ");
  const given = Buffer.from(encoded, "base64").toString("utf-8");
  if (scheme.toLowerCase() === "basic" && timingSafeEqual(digest(given), digest(`${user}:${password}`))) {
    return NextResponse.next();
  }

  return new NextResponse("Требуется авторизация", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="Wheels", charset="UTF-8"' },
  });
}
