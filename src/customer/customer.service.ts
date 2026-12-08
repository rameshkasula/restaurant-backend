import {
  Injectable,
  NotFoundException,
  ConflictException,
  UnauthorizedException,
  BadRequestException,
} from "@nestjs/common"
import { InjectModel } from "@nestjs/mongoose"
import { Model } from "mongoose"
import { JwtService } from "@nestjs/jwt"
import { ConfigService } from "@nestjs/config"
import { Customer, CustomerDocument } from "./schemas/customer.schema"
import { RegisterCustomerDto } from "./dto/register-customer.dto"
import { LoginCustomerDto } from "./dto/login-customer.dto"
import { VerifyOtpDto } from "./dto/verify-otp.dto"
import { UpdateCustomerDto } from "./dto/update-customer.dto"
import { MailService } from "../mail/mail.service"
import { toPlainObject } from "../utils/mongoose.util"
import { RedisService } from "../redis/redis.service"
import {
  CACHE_PREFIX,
  CACHE_TTL,
  buildCacheKey,
} from "../redis/redis.constants"

@Injectable()
export class CustomerService {
  private readonly accessSecret: string
  private readonly refreshSecret: string

  constructor(
    @InjectModel(Customer.name)
    private readonly customerModel: Model<CustomerDocument>,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly mailService: MailService,
    private readonly redisService: RedisService,
  ) {
    this.accessSecret =
      this.configService.get<string>("ACCESS_TOKEN_SECRET") ||
      "super-secret-access-token-key"
    this.refreshSecret =
      this.configService.get<string>("REFRESH_TOKEN_SECRET") ||
      "super-secret-refresh-token-key"
  }

  private generateOtp(): string {
    return Math.floor(100000 + Math.random() * 900000).toString()
  }

  async register(dto: RegisterCustomerDto) {
    const email = dto.email.toLowerCase().trim()
    const existing = await this.customerModel.findOne({ email, isDeleted: false })
    if (existing) {
      throw new ConflictException("A customer with this email already exists.")
    }

    const customer = new this.customerModel({
      email,
      name: dto.name,
      phone: dto.phone,
      isDeleted: false,
    })

    const saved = await customer.save()
    return {
      message: "Registration successful. Please request an OTP to log in.",
      customer: toPlainObject(saved),
    }
  }

  async sendOtp(dto: LoginCustomerDto) {
    const email = dto.email.toLowerCase().trim()
    const customer = await this.customerModel.findOne({ email, isDeleted: false })
    if (!customer) {
      throw new NotFoundException("Customer not found. Please register first.")
    }

    const otp = this.generateOtp()
    const expires = new Date()
    expires.setMinutes(expires.getMinutes() + 10) // 10 minutes expiry

    customer.otp = otp
    customer.otpExpiresAt = expires
    await customer.save()

    // Send email
    await this.mailService.sendCustomerLoginOtp(email, otp)

    return {
      message: "OTP sent successfully to your email.",
    }
  }

  async verifyOtp(dto: VerifyOtpDto) {
    const email = dto.email.toLowerCase().trim()
    const customer = await this.customerModel.findOne({ email, isDeleted: false })
    if (!customer) {
      throw new NotFoundException("Customer not found.")
    }

    if (!customer.otp || !customer.otpExpiresAt) {
      throw new BadRequestException("OTP not requested or expired.")
    }

    if (customer.otp !== dto.code) {
      throw new UnauthorizedException("Invalid OTP code.")
    }

    if (new Date() > customer.otpExpiresAt) {
      throw new UnauthorizedException("OTP has expired.")
    }

    // Clear OTP
    customer.otp = undefined
    customer.otpExpiresAt = undefined

    // Generate tokens
    const accessTokenPayload = {
      sub: customer._id.toString(),
      email: customer.email,
      role: "customer",
    }
    const accessToken = await this.jwtService.signAsync(accessTokenPayload, {
      secret: this.accessSecret,
      expiresIn: "15m",
    })

    const refreshTokenPayload = { sub: customer._id.toString() }
    const refreshToken = await this.jwtService.signAsync(refreshTokenPayload, {
      secret: this.refreshSecret,
      expiresIn: "7d",
    })

    customer.refreshTokens.push(refreshToken)
    await customer.save()

    return {
      message: "Login successful",
      customer: {
        id: customer._id.toString(),
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
      },
      accessToken,
      refreshToken,
    }
  }

  async getProfile(id: string) {
    const cacheKey = buildCacheKey(CACHE_PREFIX.CUSTOMERS, "id", id)
    return this.redisService.getOrSet(
      cacheKey,
      CACHE_TTL.CUSTOMERS,
      async () => {
        const customer = await this.customerModel.findOne({
          _id: id,
          isDeleted: false,
        })
        if (!customer) {
          throw new NotFoundException("Customer not found.")
        }
        return toPlainObject(customer)
      },
    )
  }

  async updateProfile(id: string, dto: UpdateCustomerDto) {
    const customer = await this.customerModel.findOne({ _id: id, isDeleted: false })
    if (!customer) {
      throw new NotFoundException("Customer not found.")
    }

    if (dto.name !== undefined) customer.name = dto.name
    if (dto.phone !== undefined) customer.phone = dto.phone

    const saved = await customer.save()
    await this.redisService.del(
      buildCacheKey(CACHE_PREFIX.CUSTOMERS, "id", id),
    )
    return toPlainObject(saved)
  }

  async deleteProfile(id: string) {
    const customer = await this.customerModel.findOne({ _id: id, isDeleted: false })
    if (!customer) {
      throw new NotFoundException("Customer not found.")
    }

    customer.isDeleted = true
    await customer.save()
    await this.redisService.del(
      buildCacheKey(CACHE_PREFIX.CUSTOMERS, "id", id),
    )
    return {
      message: "Customer account successfully deleted.",
    }
  }
}
