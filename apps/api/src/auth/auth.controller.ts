import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { IsEmail, IsString, MinLength } from 'class-validator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthService } from './auth.service';
import { ForgotPasswordDto, RegisterDto, ResendVerificationDto, ResetPasswordDto, TokenDto } from './dto';

class LoginDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(6)
  password!: string;
}

// No JwtAuthGuard on this controller by default - every endpoint is for
// someone who isn't logged in yet, except resend-verification below, which
// opts into JwtAuthGuard on its own.
@Controller('auth')
export class AuthController {
  constructor(private authService: AuthService) {}

  @Post('login')
  @HttpCode(200)
  login(@Body() dto: LoginDto) {
    return this.authService.login(dto.email, dto.password);
  }

  @Post('register')
  @HttpCode(200)
  register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  // Always answers { ok: true }, whether or not the email has an account,
  // so this can't be used to find out who's signed up.
  @Post('forgot-password')
  @HttpCode(200)
  async forgotPassword(@Body() dto: ForgotPasswordDto) {
    await this.authService.requestPasswordReset(dto.email, dto.lang ?? 'en');
    return { ok: true };
  }

  @Post('reset-password')
  @HttpCode(200)
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto.token, dto.password);
  }

  // The landing page for every AccountToken link: sign-up email
  // verification, and the three Settings "confirm this change" links (see
  // UsersService.requestAccountChange). The `type` in the response tells the
  // frontend which message to show.
  @Post('confirm-account')
  @HttpCode(200)
  confirmAccount(@Body() dto: TokenDto) {
    return this.authService.confirmAccountAction(dto.token);
  }

  // Resending the sign-up verification email needs to know WHO - the only
  // endpoint on this controller that requires being logged in (but
  // deliberately not EmailVerifiedGuard, or this would be unreachable).
  @UseGuards(JwtAuthGuard)
  @Post('resend-verification')
  @HttpCode(200)
  async resendVerification(@Body() dto: ResendVerificationDto, @CurrentUser() user: { userId: string }) {
    await this.authService.resendVerification(user.userId, dto.lang ?? 'en');
    return { ok: true };
  }
}
