import {
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MinLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { UserRole } from '../../user/enums/user-role.enum';

export class RegisterDto {
  @ApiProperty({
    example: 'newuser@example.com',
    description: 'Unique email address of the user',
  })
  @IsEmail()
  @IsNotEmpty()
  email: string;

  @ApiProperty({
    example: 'Password@123',
    description: 'Account password (minimum 6 characters)',
    minLength: 6,
  })
  @IsString()
  @IsNotEmpty()
  @MinLength(6)
  password: string;

  @ApiProperty({
    enum: UserRole,
    example: UserRole.RESTAURANT_OWNER,
    description: 'Role assigned to the user',
  })
  @IsEnum(UserRole)
  @IsNotEmpty()
  role: UserRole;

  @ApiPropertyOptional({
    example: '60d5ecb8b5c9c22b4c8b4567',
    description: 'Organization ID if user belongs to an organization',
  })
  @IsOptional()
  @IsString()
  organizationId?: string;

  @ApiPropertyOptional({
    example: '60d5ecb8b5c9c22b4c8b4568',
    description: 'Outlet ID if user belongs to a specific outlet',
  })
  @IsOptional()
  @IsString()
  outletId?: string;
}
