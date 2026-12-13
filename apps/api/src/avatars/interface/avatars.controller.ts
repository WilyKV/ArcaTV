import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, UseGuards } from '@nestjs/common';
import { ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  avatarListResponseSchema,
  createAvatarSchema,
  type AvatarListResponse,
  type AvatarResponse,
} from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';
import { avatarIdParamSchema } from '@arcatv/shared';

import { AdminGuard } from '../../admin/interface/admin.guard.js';
import { PrismaAvatarRepository } from '../infrastructure/prisma-avatar.repository.js';

class CreateAvatarDto extends createZodDto(createAvatarSchema) {}
class AvatarIdParamDto extends createZodDto(avatarIdParamSchema) {}

/**
 * Avatar catalog. `GET /avatars` is available to any authenticated user (to
 * populate the avatar picker); create/delete are admin-only via `AdminGuard`.
 */
@ApiTags('avatars')
@Controller('avatars')
export class AvatarsController {
  constructor(private readonly repository: PrismaAvatarRepository) {}

  @Get()
  @ApiResponse({ status: 200, description: 'The avatar catalog.' })
  async list(): Promise<AvatarListResponse> {
    const items = await this.repository.list();
    return avatarListResponseSchema.parse({ items });
  }

  @Post()
  @UseGuards(AdminGuard)
  @ApiResponse({ status: 201, description: 'Avatar added to the catalog.' })
  async create(@Body() body: CreateAvatarDto): Promise<AvatarResponse> {
    return this.repository.create({ label: body.label, image: body.image });
  }

  @Delete(':avatarId')
  @UseGuards(AdminGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiResponse({ status: 204, description: 'Avatar removed from the catalog.' })
  async remove(@Param() params: AvatarIdParamDto): Promise<void> {
    await this.repository.delete(params.avatarId);
  }
}
