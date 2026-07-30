/* eslint-disable prettier/prettier */
import { Injectable, Logger } from '@nestjs/common';
import { MailerService } from '@nestjs-modules/mailer';
import {
  getRestaurantRequestReceivedTemplate,
  getRestaurantRequestApprovedTemplate,
  getRestaurantRequestDeclinedTemplate,
  getPasswordResetOtpTemplate,
  getAccountCreatedTemplate,
  getCustomerLoginOtpTemplate,
} from './templates/email-templates';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(private readonly mailerService: MailerService) {}

  /**
   * General-purpose raw mail sender
   */
  async sendMail(to: string, subject: string, html: string): Promise<boolean> {
    try {
      this.logger.log(`Sending email to ${to} with subject: "${subject}"...`);
      await this.mailerService.sendMail({
        to,
        subject,
        html,
      });
      this.logger.log(`Email successfully sent to ${to}`);
      return true;
    } catch (error) {
      this.logger.error(`Failed to send email to ${to}: ${error.message}`, error.stack);
      return false;
    }
  }

  /**
   * Scenario: Restaurant Request Received (Onboarding submission confirmation)
   */
  async sendRestaurantRequestReceived(
    to: string,
    name: string,
    restaurantName: string,
    phone: string,
    city?: string,
    state?: string,
    message?: string,
  ): Promise<boolean> {
    const subject = `We received your request for ${restaurantName}!`;
    const html = getRestaurantRequestReceivedTemplate(
      name,
      restaurantName,
      to,
      phone,
      city,
      state,
      message,
    );
    return this.sendMail(to, subject, html);
  }

  /**
   * Scenario: Restaurant Request Approved (Onboarding complete)
   */
  async sendRestaurantRequestApproved(
    to: string,
    name: string,
    restaurantName: string,
  ): Promise<boolean> {
    const subject = `Congratulations! Your request for ${restaurantName} has been approved`;
    const html = getRestaurantRequestApprovedTemplate(name, restaurantName);
    return this.sendMail(to, subject, html);
  }

  /**
   * Scenario: Restaurant Request Declined
   */
  async sendRestaurantRequestDeclined(
    to: string,
    name: string,
    restaurantName: string,
  ): Promise<boolean> {
    const subject = `Update on your request for ${restaurantName}`;
    const html = getRestaurantRequestDeclinedTemplate(name, restaurantName);
    return this.sendMail(to, subject, html);
  }

  /**
   * Scenario: Password Reset OTP
   */
  async sendPasswordResetOtp(to: string, otp: string): Promise<boolean> {
    const subject = `Your Password Reset Code - ${otp}`;
    const html = getPasswordResetOtpTemplate(otp);
    return this.sendMail(to, subject, html);
  }

  /**
   * Scenario: Account Created
   */
  async sendAccountCreated(
    to: string,
    email: string,
    plainPassword?: string,
    orgName?: string,
    outletName?: string,
  ): Promise<boolean> {
    const subject = 'Your Account has been Created - TheSmartBills';
    const html = getAccountCreatedTemplate(email, plainPassword, orgName, outletName);
    return this.sendMail(to, subject, html);
  }

  /**
   * Scenario: Customer Login OTP
   */
  async sendCustomerLoginOtp(to: string, otp: string): Promise<boolean> {
    const subject = `Your Customer Login Verification Code - ${otp}`;
    const html = getCustomerLoginOtpTemplate(otp);
    return this.sendMail(to, subject, html);
  }
}
