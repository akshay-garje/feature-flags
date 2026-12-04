import type { NestExpressApplication } from '@nestjs/platform-express';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { type AppConfig, CONFIG } from './config.js';

const WEB_DIST = fileURLToPath(new URL('../../web/dist', import.meta.url));

// shared by main.ts and the tests
export function setup(app: NestExpressApplication): void {
  const config = app.get<AppConfig>(CONFIG);
  app.setGlobalPrefix('api');
  app.enableShutdownHooks();
  if (config.trustProxy) app.set('trust proxy', true);
  if (config.corsOrigin) app.enableCors({ origin: config.corsOrigin });
  // in the Docker image the built web app sits next to the API and is served from /
  if (existsSync(WEB_DIST)) app.useStaticAssets(WEB_DIST);
}
