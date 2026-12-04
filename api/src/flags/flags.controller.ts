import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { AdminGuard } from '../auth/admin.guard.js';
import { ProjectId } from '../auth/project-id.decorator.js';
import { CreateFlagDto, UpdateFlagDto } from './flags.dto.js';
import { FlagsService } from './flags.service.js';

@Controller('flags')
@UseGuards(AdminGuard)
export class FlagsController {
  constructor(private readonly flags: FlagsService) {}

  @Get()
  list(@ProjectId() projectId: string) {
    return this.flags.list(projectId);
  }

  @Post()
  create(@ProjectId() projectId: string, @Body() dto: CreateFlagDto) {
    return this.flags.create(projectId, dto);
  }

  @Get(':key')
  get(@ProjectId() projectId: string, @Param('key') key: string) {
    return this.flags.get(projectId, key);
  }

  @Patch(':key')
  update(
    @ProjectId() projectId: string,
    @Param('key') key: string,
    @Body() dto: UpdateFlagDto,
  ) {
    return this.flags.update(projectId, key, dto);
  }

  @Delete(':key')
  @HttpCode(204)
  remove(@ProjectId() projectId: string, @Param('key') key: string) {
    return this.flags.remove(projectId, key);
  }

  @Get(':key/history')
  history(@ProjectId() projectId: string, @Param('key') key: string) {
    return this.flags.history(projectId, key);
  }
}
