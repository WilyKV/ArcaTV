import { BadRequestException, Body, Controller, Get, Header, HttpCode, HttpStatus, NotFoundException, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  adminOverviewResponseSchema,
  adminUsersResponseSchema,
  issueInvitationResponseSchema,
  type AdminOverviewResponse,
  type AdminUsersResponse,
  type IssueInvitationResponse,
} from '@arcatv/shared';

import { RegistrationInvitationService } from '../../account/infrastructure/registration-invitation.service.js';
import { GetAdminOverviewUseCase } from '../application/use-cases/get-admin-overview.use-case.js';
import { GetAdminUsersUseCase } from '../application/use-cases/get-admin-users.use-case.js';
import { AdminTargetUserNotFoundError, SetUserAdminUseCase } from '../application/use-cases/set-user-admin.use-case.js';
import { AdminGuard } from './admin.guard.js';
import { AdminUserIdParamDto } from './dto/admin-user-id-param.dto.js';
import { AdminUsersQueryDto } from './dto/admin-users-query.dto.js';
import { IssueInvitationDto } from './dto/issue-invitation.dto.js';
import { SetUserAdminDto } from './dto/set-user-admin.dto.js';

/**
 * Admin panel HTTP boundary. Every route is behind the global JwtAuthGuard AND
 * the AdminGuard (403 for non-admins). Reads are aggregate platform overviews /
 * the user directory. Admins can issue invitations to the private allowlist
 * and manage administrative roles.
 */
@ApiTags('admin')
@Controller('admin')
@UseGuards(AdminGuard)
export class AdminController {
  constructor(
    private readonly getAdminOverviewUseCase: GetAdminOverviewUseCase,
    private readonly getAdminUsersUseCase: GetAdminUsersUseCase,
    private readonly setUserAdminUseCase: SetUserAdminUseCase,
    private readonly invitations: RegistrationInvitationService,
  ) {}

  @Post('invitations')
  @Header('Cache-Control', 'no-store')
  createInvitation(@Body() request: IssueInvitationDto): IssueInvitationResponse {
    const invitation = this.invitations.issue(request.email);
    if (invitation === null) throw new BadRequestException('The email is not on the private invite list.');
    return issueInvitationResponseSchema.parse(invitation);
  }

  @Get('overview')
  async overview(): Promise<AdminOverviewResponse> {
    return adminOverviewResponseSchema.parse(await this.getAdminOverviewUseCase.execute());
  }

  @Get('users')
  async users(@Query() query: AdminUsersQueryDto): Promise<AdminUsersResponse> {
    const result = await this.getAdminUsersUseCase.execute({
      ...(query.search !== undefined ? { search: query.search } : {}),
      page: query.page,
      pageSize: query.pageSize,
    });
    return adminUsersResponseSchema.parse(result);
  }

  @Patch('users/:userId/admin')
  @HttpCode(HttpStatus.NO_CONTENT)
  async setUserAdmin(@Param() params: AdminUserIdParamDto, @Body() body: SetUserAdminDto): Promise<void> {
    try {
      await this.setUserAdminUseCase.execute({ userId: params.userId, isAdmin: body.isAdmin });
    } catch (error) {
      if (error instanceof AdminTargetUserNotFoundError) {
        throw new NotFoundException(error.message);
      }
      throw error;
    }
  }
}
