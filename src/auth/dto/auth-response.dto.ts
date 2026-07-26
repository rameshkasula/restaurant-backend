import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { UserRole } from '../../user/enums/user-role.enum';
import { UserStatus } from '../../user/enums/user-status.enum';

export class UserResponseDto {
  @ApiProperty({ example: '60d5ecb8b5c9c22b4c8b4567' })
  _id: string;

  @ApiProperty({ example: 'user@example.com' })
  email: string;

  @ApiProperty({ enum: UserRole, example: UserRole.RESTAURANT_OWNER })
  role: UserRole;

  @ApiProperty({ enum: UserStatus, example: UserStatus.ACTIVE })
  status: UserStatus;

  @ApiProperty({ example: true })
  isVerified: boolean;

  @ApiPropertyOptional({ example: '60d5ecb8b5c9c22b4c8b4568', nullable: true })
  organizationId?: string | null;

  @ApiPropertyOptional({ example: '60d5ecb8b5c9c22b4c8b4569', nullable: true })
  outletId?: string | null;
}

export class LoginResponseDto {
  @ApiProperty({ example: 'Login successful' })
  message: string;

  @ApiProperty({ type: UserResponseDto })
  user: UserResponseDto;

  @ApiProperty({
    example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
    description: 'Short-lived JWT Access Token (expires in 15 mins)',
  })
  accessToken: string;
}

export class RefreshResponseDto {
  @ApiProperty({ example: 'Access token refreshed successfully' })
  message: string;

  @ApiProperty({
    example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
    description: 'New short-lived JWT Access Token (expires in 15 mins)',
  })
  accessToken: string;
}

export class MessageResponseDto {
  @ApiProperty({ example: 'Operation completed successfully' })
  message: string;
}
