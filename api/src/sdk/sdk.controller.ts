import {
  Controller,
  Get,
  Headers,
  HttpException,
  HttpStatus,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { ClientGuard } from '../auth/client.guard.js';
import { ProjectId } from '../auth/project-id.decorator.js';
import { FlagsService } from '../flags/flags.service.js';
import { FlagStream } from './flag-stream.js';

@Controller('sdk')
@UseGuards(ClientGuard)
export class SdkController {
  constructor(
    private readonly flags: FlagsService,
    private readonly stream: FlagStream,
  ) {}

  // For SDKs that poll. When nothing changed this is one indexed lookup and a 304.
  @Get('flags')
  async snapshot(
    @ProjectId() projectId: string,
    @Headers('if-none-match') ifNoneMatch: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const etag = `"${await this.flags.version(projectId)}"`;
    response.setHeader('ETag', etag);
    response.setHeader('Cache-Control', 'no-cache');
    if (ifNoneMatch === etag) {
      response.status(HttpStatus.NOT_MODIFIED);
      return;
    }
    const snapshot = await this.flags.snapshot(projectId);
    // a change may have landed between the two reads
    response.setHeader('ETag', `"${snapshot.version}"`);
    return snapshot;
  }

  @Get('stream')
  async events(@ProjectId() projectId: string, @Res() response: Response) {
    if (!this.stream.hasRoom(projectId)) {
      throw new HttpException(
        'Too many open streams for this project',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    response.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    // headers are already sent, so all we can do is close; EventSource retries by itself
    await this.stream.open(projectId, response).catch(() => response.end());
  }
}
