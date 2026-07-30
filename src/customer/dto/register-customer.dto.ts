import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class RegisterCustomerDto {
  @ApiProperty({ example: 'customer@example.com', description: 'Email address of the customer' })
  @IsEmail()
  @IsNotEmpty()
  readonly email: string;

  @ApiProperty({ example: 'John Doe', description: 'Name of the customer' })
  @IsString()
  @IsNotEmpty()
  readonly name: string;

  @ApiProperty({ example: '+919876543210', description: 'Mobile number of the customer', required: false })
  @IsString()
  @IsOptional()
  readonly phone?: string;
}
