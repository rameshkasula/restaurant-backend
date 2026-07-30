/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable prettier/prettier */
import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  UseGuards,
  Req,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { CustomerService } from './customer.service';
import { RegisterCustomerDto } from './dto/register-customer.dto';
import { LoginCustomerDto } from './dto/login-customer.dto';
import { VerifyOtpDto } from './dto/verify-otp.dto';
import { UpdateCustomerDto } from './dto/update-customer.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

@ApiTags('Customer')
@Controller('customer')
export class CustomerController {
  constructor(private readonly customerService: CustomerService) {}

  @Post('auth/register')
  @ApiOperation({ summary: 'Register a new customer' })
  register(@Body() dto: RegisterCustomerDto) {
    return this.customerService.register(dto);
  }

  @Post('auth/send-otp')
  @ApiOperation({ summary: 'Request login OTP sent to email' })
  sendOtp(@Body() dto: LoginCustomerDto) {
    return this.customerService.sendOtp(dto);
  }

  @Post('auth/verify-otp')
  @ApiOperation({ summary: 'Verify OTP and login' })
  verifyOtp(@Body() dto: VerifyOtpDto) {
    return this.customerService.verifyOtp(dto);
  }

  @Get('profile')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({ summary: 'Get currently logged in customer profile' })
  getProfile(@Req() req: any) {
    const customerId = req.user.sub;
    return this.customerService.getProfile(customerId);
  }

  @Patch('profile')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({ summary: 'Update customer profile' })
  updateProfile(@Req() req: any, @Body() dto: UpdateCustomerDto) {
    const customerId = req.user.sub;
    return this.customerService.updateProfile(customerId, dto);
  }

  @Delete()
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({ summary: 'Delete customer account' })
  deleteProfile(@Req() req: any) {
    const customerId = req.user.sub;
    return this.customerService.deleteProfile(customerId);
  }
}
