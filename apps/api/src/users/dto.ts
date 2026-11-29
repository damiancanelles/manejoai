import { IsEmail, IsIn, IsOptional, IsString, MinLength } from 'class-validator';

export class ChangePasswordDto {
  @IsString()
  currentPassword!: string;

  @IsString()
  @MinLength(8, { message: 'New password must be at least 8 characters' })
  newPassword!: string;
}

export class RegisterPushTokenDto {
  // An Expo push token, e.g. "ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]" -
  // not validated more strictly than "a string", since Expo's own token
  // format isn't a stable contract to hard-code a regex against.
  @IsString()
  token!: string;
}

// POST /users/me/request-change - see UsersService.requestAccountChange.
// Changing email or phone needs newValue; changing password needs
// newPassword instead - validated together in the service, since which one
// is required depends on `type`.
export class RequestAccountChangeDto {
  @IsIn(['email', 'phone', 'password'])
  type!: 'email' | 'phone' | 'password';

  @IsString()
  currentPassword!: string;

  @IsOptional()
  @IsString()
  newValue?: string;

  @IsOptional()
  @IsString()
  @MinLength(8, { message: 'Password must be at least 8 characters' })
  newPassword?: string;

  // Accepted but ignored by UsersService.requestAccountChange - every
  // outbound system email is English only now, regardless of UI language.
  @IsOptional()
  @IsIn(['en', 'es'])
  lang?: 'en' | 'es';
}

export class CreateCrewUserDto {
  @IsString()
  name!: string;

  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(8, { message: 'Password must be at least 8 characters' })
  password!: string;
}
