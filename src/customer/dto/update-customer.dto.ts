import { ApiProperty } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';

export class UpdateCustomerDto {
  @ApiProperty({ example: 'John Doe Jr.', description: 'Updated name', required: false })
  @IsString()
  @IsOptional()
  readonly name?: string;

  @ApiProperty({ example: '+919876543211', description: 'Updated mobile number', required: false })
  @IsString()
  @IsOptional()
  readonly phone?: string;
}
