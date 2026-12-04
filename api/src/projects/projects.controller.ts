import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { IsBoolean, IsOptional } from 'class-validator';
import { ProjectsService } from './projects.service.js';
import { SignupLimitGuard } from './signup-limit.guard.js';

class CreateProjectDto {
  @IsOptional()
  @IsBoolean()
  withSampleFlags?: boolean;
}

@Controller('projects')
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}

  // the only place the admin key is ever returned
  @Post()
  @UseGuards(SignupLimitGuard)
  create(@Body() dto: CreateProjectDto) {
    return this.projects.create(dto.withSampleFlags ?? false);
  }
}
