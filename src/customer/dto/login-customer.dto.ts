import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsNotEmpty } from 'class-validator';

export class LoginCustomerDto {
  @ApiProperty({ example: 'customer@example.com', description: 'Email address of the customer' })
  @IsEmail()
  @IsNotEmpty()
  readonly email: string;
}
