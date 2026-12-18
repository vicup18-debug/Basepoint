import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { UPLOAD_DIR } from "./common/storage";
import { AppModule } from "./app.module";

async function bootstrap() {
  try {
    process.loadEnvFile(".env");
  } catch {
    // No .env file: rely on the real environment (production, Docker).
  }
  // rawBody: the Paystack webhook signature is checked against the exact bytes sent.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });
  // Product and category photos uploaded in the admin (see common/storage.ts).
  app.useStaticAssets(UPLOAD_DIR, { prefix: "/uploads", maxAge: "30d", index: false, dotfiles: "deny" });
  app.setGlobalPrefix("api/v1");
  const origins = (
    process.env.CORS_ORIGINS ??
    "http://localhost:3000,http://localhost:3001,http://localhost:3002,http://localhost:3003"
  )
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  // Credentials: the storefront, admin and rider apps send their sign-in cookies with requests.
  app.enableCors({ origin: origins, credentials: true });
  // Behind a load balancer or proxy, trust it for the shopper's IP (used by rate limits).
  if (process.env.TRUST_PROXY)
    app
      .getHttpAdapter()
      .getInstance()
      .set("trust proxy", Number(process.env.TRUST_PROXY) || 1);
  app.enableShutdownHooks();
  const port = Number(process.env.PORT ?? 4000);
  await app.listen(port);
  console.log(`Base Point API listening on http://localhost:${port}/api/v1`);
}

void bootstrap();
