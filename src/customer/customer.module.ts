import { Module } from "@nestjs/common"
import { MongooseModule } from "@nestjs/mongoose"
import { Customer, CustomerSchema } from "./schemas/customer.schema"
import { CustomerService } from "./customer.service"
import { CustomerController } from "./customer.controller"
import { AuthModule } from "../auth/auth.module"
import { MailModule } from "../mail/mail.module"

@Module({
  imports: [
    MongooseModule.forFeature([{ name: Customer.name, schema: CustomerSchema }]),
    AuthModule,
    MailModule,
  ],
  controllers: [CustomerController],
  providers: [CustomerService],
  exports: [CustomerService],
})
export class CustomerModule {}
