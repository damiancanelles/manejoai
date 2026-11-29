import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { SubscriptionGuard } from '../common/guards/subscription.guard';
import { EmailVerifiedGuard } from '../common/guards/email-verified.guard';
import { CrewGuard } from '../common/guards/crew.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { UsersService } from './users.service';
import { ChangePasswordDto, CreateCrewUserDto, RegisterPushTokenDto, RequestAccountChangeDto } from './dto';

@UseGuards(JwtAuthGuard)
@Controller('users')
export class UsersController {
  constructor(private usersService: UsersService) {}

  // Current user's own profile (email, phone, verification status) - used by
  // Settings and by the "verify your email" screen to check whether a
  // confirmation clicked in another tab has landed yet.
  @Get('me')
  getMe(@CurrentUser() user: { userId: string }) {
    return this.usersService.getMe(user.userId);
  }

  // Every logged-in user (staff, admin, or crew) can change their own
  // password - there's no "manage other users" surface for this, just this
  // self-service one. Kept as an immediate change for the mobile app, which
  // still calls this directly; the web app now uses request-change below.
  @Patch('me/password')
  changePassword(@Body() dto: ChangePasswordDto, @CurrentUser() user: { userId: string }) {
    return this.usersService.changePassword(user.userId, dto.currentPassword, dto.newPassword);
  }

  // Email/phone/password change for the web app - never applies
  // immediately, always emails a confirmation link to the current address
  // on file first (see UsersService.requestAccountChange). Deliberately NOT
  // behind EmailVerifiedGuard - still reachable while blocked on
  // verification, same reasoning as resend-verification.
  @Post('me/request-change')
  requestChange(@Body() dto: RequestAccountChangeDto, @CurrentUser() user: { userId: string }) {
    return this.usersService.requestAccountChange(user.userId, dto);
  }

  // Called by the mobile app once it has notification permission and an
  // Expo push token - registration only, see UsersService.registerPushToken.
  @Patch('me/push-token')
  registerPushToken(@Body() dto: RegisterPushTokenDto, @CurrentUser() user: { userId: string }) {
    return this.usersService.registerPushToken(user.userId, dto.token);
  }

  // ---- Crew (Team) management - ADMIN/STAFF only, see CrewGuard ----

  @UseGuards(SubscriptionGuard, EmailVerifiedGuard, CrewGuard)
  @Post()
  createCrew(@Body() dto: CreateCrewUserDto, @CurrentUser() user: { businessId: string }) {
    return this.usersService.createCrewUser(user.businessId, dto);
  }

  @UseGuards(SubscriptionGuard, EmailVerifiedGuard, CrewGuard)
  @Get()
  listCrew(@CurrentUser() user: { businessId: string }) {
    return this.usersService.listCrew(user.businessId);
  }

  @UseGuards(SubscriptionGuard, EmailVerifiedGuard, CrewGuard)
  @Get(':id')
  findCrew(@Param('id') id: string, @CurrentUser() user: { businessId: string }) {
    return this.usersService.findCrewUser(id, user.businessId);
  }

  @UseGuards(SubscriptionGuard, EmailVerifiedGuard, CrewGuard)
  @Delete(':id')
  deactivateCrew(@Param('id') id: string, @CurrentUser() user: { businessId: string }) {
    return this.usersService.deactivateCrewUser(id, user.businessId);
  }
}
