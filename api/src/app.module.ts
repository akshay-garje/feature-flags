import { Module, ValidationPipe } from '@nestjs/common';
import { APP_PIPE } from '@nestjs/core';
import { AdminGuard } from './auth/admin.guard.js';
import { ClientGuard } from './auth/client.guard.js';
import { CONFIG, loadConfig } from './config.js';
import { Database } from './db/database.js';
import { FlagsController } from './flags/flags.controller.js';
import { FlagsService } from './flags/flags.service.js';
import { HealthController } from './health.controller.js';
import { ProjectsController } from './projects/projects.controller.js';
import { ProjectsService } from './projects/projects.service.js';
import { SignupLimitGuard } from './projects/signup-limit.guard.js';
import { FlagStream } from './sdk/flag-stream.js';
import { SdkController } from './sdk/sdk.controller.js';

@Module({
  controllers: [
    ProjectsController,
    FlagsController,
    SdkController,
    HealthController,
  ],
  providers: [
    { provide: CONFIG, useFactory: () => loadConfig() },
    {
      provide: APP_PIPE,
      useValue: new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    },
    Database,
    ProjectsService,
    FlagsService,
    FlagStream,
    AdminGuard,
    ClientGuard,
    SignupLimitGuard,
  ],
})
export class AppModule {}
