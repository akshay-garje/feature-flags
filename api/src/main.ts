import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { type AppConfig, CONFIG } from './config.js';
import { setup } from './setup.js';

const app = await NestFactory.create<NestExpressApplication>(AppModule);
setup(app);
await app.listen(app.get<AppConfig>(CONFIG).port);
