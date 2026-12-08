/* eslint-disable @typescript-eslint/no-unsafe-assignment */
import {
  Injectable,
  UnauthorizedException,
  BadRequestException,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { User, UserDocument } from '../user/schemas/user.schema';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { MailService } from '../mail/mail.service';
import { ResendOtpDto } from './dto/resend-otp.dto';
import { VerifyOtpDto } from './dto/verify-otp.dto';
import { ResetPasswordDto } from './dto/forgot-password.dto';
import { hashPassword } from '../utils/hash.util';
import { toPlainObject } from '../utils/mongoose.util';
import { RedisService } from '../redis/redis.service';
import {
  CACHE_PREFIX,
  CACHE_TTL,
  buildCacheKey,
} from '../redis/redis.constants';

@Injectable()
export class AuthService {
  private readonly accessSecret: string;
  private readonly refreshSecret: string;

  constructor(
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly mailService: MailService,
    private readonly redisService: RedisService,
  ) {
    this.accessSecret =
      this.configService.get<string>('ACCESS_TOKEN_SECRET') ||
      'super-secret-access-token-key';
    this.refreshSecret =
      this.configService.get<string>('REFRESH_TOKEN_SECRET') ||
      'super-secret-refresh-token-key';
  }

  private generateOtp(): string {
    return Math.floor(100000 + Math.random() * 900000).toString();
  }

  async register(registerDto: RegisterDto): Promise<any> {
    const email = registerDto.email.toLowerCase().trim();

    const existingUser = await this.userModel
      .findOne({ email, isDeleted: false })
      .exec();

    if (existingUser) {
      throw new ConflictException('A user with this email already exists.');
    }

    const hashedPassword = hashPassword(registerDto.password);

    const createdUser = new this.userModel({
      email,
      passwordHash: hashedPassword,
      role: registerDto.role,
      organizationId: registerDto.organizationId
        ? new Types.ObjectId(registerDto.organizationId)
        : null,
      outletId: registerDto.outletId
        ? new Types.ObjectId(registerDto.outletId)
        : null,
      status: 'active',
      isVerified: false,
      refreshTokens: [],
    });

    const saved = await createdUser.save();
    await this.redisService.delByPattern(`${CACHE_PREFIX.USERS}:*`);
    return {
      message: 'User registered successfully. Please verify your OTP.',
      user: toPlainObject(saved),
    };
  }

  async login(loginDto: LoginDto): Promise<{
    message: string;
    user: any;
    accessToken: string;
    refreshToken: string;
  }> {
    const { email, password } = loginDto;

    const user = await this.userModel
      .findOne({
        email: email.toLowerCase().trim(),
        isDeleted: false,
      })
      .exec();

    if (!user) {
      throw new UnauthorizedException('Invalid email or password');
    }

    // Verify password hash
    const hashedPassword = hashPassword(password);
    if (user.passwordHash !== hashedPassword) {
      throw new UnauthorizedException('Invalid email or password');
    }

    // Generate short-lived Access Token (15 mins)
    const accessTokenPayload = {
      sub: user._id.toString(),
      email: user.email,
      role: user.role,
      organizationId: user.organizationId
        ? user.organizationId.toString()
        : null,
      outletId: user.outletId ? user.outletId.toString() : null,
    };
    const accessToken = await this.jwtService.signAsync(accessTokenPayload, {
      secret: this.accessSecret,
      expiresIn: '15m',
    });

    // Generate long-lived Refresh Token (7 days)
    const refreshTokenPayload = { sub: user._id.toString() };
    const refreshToken = await this.jwtService.signAsync(refreshTokenPayload, {
      secret: this.refreshSecret,
      expiresIn: '7d',
    });

    // Store refresh token in user document array for revocation tracking
    user.refreshTokens.push(refreshToken);
    await user.save();

    return {
      message: 'Login successful',
      user: {
        id: user._id.toString(),
        email: user.email,
        role: user.role,
        organizationId: user.organizationId
          ? user.organizationId.toString()
          : null,
        outletId: user.outletId ? user.outletId.toString() : null,
      },
      accessToken,
      refreshToken,
    };
  }

  async refresh(refreshToken: string): Promise<{
    message: string;
    accessToken: string;
  }> {
    if (!refreshToken) {
      throw new UnauthorizedException('Refresh token missing');
    }

    let payload: any;
    try {
      payload = await this.jwtService.verifyAsync(refreshToken, {
        secret: this.refreshSecret,
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    const userId = payload.sub;
    const user = await this.userModel
      .findOne({ _id: userId, isDeleted: false })
      .exec();

    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    // Verify that token exists in database array (revocation check)
    if (!user.refreshTokens.includes(refreshToken)) {
      throw new UnauthorizedException('Refresh token has been revoked');
    }

    // Generate new Access Token
    const accessTokenPayload = {
      sub: user._id.toString(),
      email: user.email,
      role: user.role,
      organizationId: user.organizationId
        ? user.organizationId.toString()
        : null,
      outletId: user.outletId ? user.outletId.toString() : null,
    };
    const accessToken = await this.jwtService.signAsync(accessTokenPayload, {
      secret: this.accessSecret,
      expiresIn: '15m',
    });

    return {
      message: 'Access token refreshed successfully',
      accessToken,
    };
  }

  async logout(refreshToken: string): Promise<{ message: string }> {
    if (!refreshToken) {
      return { message: 'Logged out successfully' };
    }

    try {
      const payload: any = this.jwtService.decode(refreshToken);
      if (payload && payload.sub) {
        const user = await this.userModel.findById(payload.sub).exec();
        if (user) {
          // Filter out exact refresh token
          user.refreshTokens = user.refreshTokens.filter(
            (t) => t !== refreshToken,
          );
          await user.save();
        }
      }
    } catch {
      // Fail silently if token is malformed
    }

    return { message: 'Logged out successfully' };
  }

  async resendOtp(resendOtpDto: ResendOtpDto): Promise<{ message: string }> {
    const { email } = resendOtpDto;
    const user = await this.userModel
      .findOne({ email: email.toLowerCase().trim(), isDeleted: false })
      .exec();

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const otp = this.generateOtp();
    const otpExpiry = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes from now

    user.otp = otp;
    user.otpExpiry = otpExpiry;
    await user.save();

    await this.mailService.sendPasswordResetOtp(email, otp);
    console.log(`[DEV] Generated OTP for ${email}: ${otp}`);

    return { message: 'OTP sent successfully' };
  }

  async verifyOtp(verifyOtpDto: VerifyOtpDto): Promise<{ message: string }> {
    const { email, otp } = verifyOtpDto;
    const user = await this.userModel
      .findOne({ email: email.toLowerCase().trim(), isDeleted: false })
      .exec();

    if (!user) {
      throw new NotFoundException('User not found');
    }

    if (user.isVerified) {
      return { message: 'User is already verified' };
    }

    if (user.otp !== otp) {
      throw new BadRequestException('Invalid OTP');
    }

    if (!user.otpExpiry || user.otpExpiry < new Date()) {
      throw new BadRequestException('OTP has expired');
    }

    user.isVerified = true;
    user.otp = null;
    user.otpExpiry = null;
    await user.save();
    await Promise.all([
      this.redisService.del(
        buildCacheKey(CACHE_PREFIX.AUTH_PROFILE, user._id.toString()),
      ),
      this.redisService.delByPattern(`${CACHE_PREFIX.USERS}:*`),
    ]);

    return { message: 'OTP verified successfully' };
  }

  async getUserProfile(userId: string): Promise<any> {
    const cacheKey = buildCacheKey(CACHE_PREFIX.AUTH_PROFILE, userId);
    return this.redisService.getOrSet(
      cacheKey,
      CACHE_TTL.AUTH_PROFILE,
      async () => {
        const user = await this.userModel
          .findById(userId)
          .populate('organizationId')
          .populate('outletId')
          .exec();

        if (!user) {
          throw new NotFoundException('User not found');
        }

        return toPlainObject(user);
      },
    );
  }

  async forgotPassword(email: string): Promise<{ message: string }> {
    const user = await this.userModel
      .findOne({ email: email.toLowerCase().trim(), isDeleted: false })
      .exec();

    if (!user) {
      throw new NotFoundException('User not found');
    }

    if (!user.isVerified) {
      throw new BadRequestException('User is not verified.');
    }

    const otp = this.generateOtp();
    const otpExpiry = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes expiry

    user.otp = otp;
    user.otpExpiry = otpExpiry;
    await user.save();

    await this.mailService.sendPasswordResetOtp(user.email, otp);
    console.log(`[DEV] Password Reset OTP for ${user.email}: ${otp}`);

    return { message: 'Password reset OTP sent successfully' };
  }

  async verifyResetOtp(verifyOtpDto: VerifyOtpDto): Promise<{ message: string; resetToken: string }> {
    const { email, otp } = verifyOtpDto;
    const user = await this.userModel
      .findOne({ email: email.toLowerCase().trim(), isDeleted: false })
      .exec();

    if (!user) {
      throw new NotFoundException('User not found');
    }

    if (user.otp !== otp) {
      throw new BadRequestException('Invalid OTP');
    }

    if (!user.otpExpiry || user.otpExpiry < new Date()) {
      throw new BadRequestException('OTP has expired');
    }

    // Clear OTP details upon verification
    user.otp = null;
    user.otpExpiry = null;
    await user.save();

    // Generate a secure, short-lived reset token containing user ID and email
    const resetToken = await this.jwtService.signAsync(
      { sub: user._id.toString(), email: user.email },
      { secret: this.accessSecret, expiresIn: '10m' },
    );

    return {
      message: 'OTP verified successfully. Use the reset token to update your password.',
      resetToken,
    };
  }

  async resetPassword(resetPasswordDto: ResetPasswordDto): Promise<{ message: string }> {
    const { email, resetToken, newPassword } = resetPasswordDto;

    let payload: any;
    try {
      payload = await this.jwtService.verifyAsync(resetToken, {
        secret: this.accessSecret,
      });
    } catch {
      throw new BadRequestException('Invalid or expired password reset token');
    }

    if (payload.email.toLowerCase().trim() !== email.toLowerCase().trim()) {
      throw new BadRequestException('Reset token does not match the provided email');
    }

    const user = await this.userModel
      .findOne({ _id: payload.sub, email: payload.email, isDeleted: false })
      .exec();

    if (!user) {
      throw new NotFoundException('User not found');
    }

    // Hash the new password and update the user record
    user.passwordHash = hashPassword(newPassword);
    // Revoke all existing refresh sessions to log out of all devices
    user.refreshTokens = [];
    await user.save();
    await this.redisService.del(
      buildCacheKey(CACHE_PREFIX.AUTH_PROFILE, user._id.toString()),
    );

    return { message: 'Password has been updated successfully' };
  }
}
