/* eslint-disable prettier/prettier */

function getBaseTemplate(title: string, bodyContent: string): string {
  const year = new Date().getFullYear();
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title}</title>
  <style>
    body {
      margin: 0;
      padding: 0;
      background-color: #f1f3f3;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
      color: #212121;
      -webkit-font-smoothing: antialiased;
    }
    .wrapper {
      width: 100%;
      background-color: #f1f3f3;
      padding: 40px 20px;
      box-sizing: border-box;
    }
    .container {
      max-width: 600px;
      margin: 0 auto;
      background-color: #ffffff;
      border-radius: 12px;
      overflow: hidden;
      box-shadow: 0 4px 12px rgba(199, 0, 54, 0.05);
      border: 1px solid #e4e4e7;
    }
    .header {
      background-color: #c70036;
      padding: 35px 40px;
      text-align: center;
    }
    .header h1 {
      color: #ffffff;
      margin: 0;
      font-size: 26px;
      font-weight: 800;
      letter-spacing: -0.5px;
    }
    .content {
      padding: 40px;
      line-height: 1.6;
      font-size: 15px;
      color: #2b2b2f;
    }
    .content h2 {
      color: #c70036;
      margin-top: 0;
      font-size: 20px;
      font-weight: 700;
      letter-spacing: -0.3px;
    }
    .footer {
      background-color: #f4f4f5;
      padding: 24px 40px;
      text-align: center;
      font-size: 12px;
      color: #565656;
      border-top: 1px solid #e4e4e7;
    }
    .footer p {
      margin: 4px 0;
    }
    .btn {
      display: inline-block;
      background-color: #c70036;
      color: #ffffff !important;
      padding: 14px 28px;
      border-radius: 6px;
      text-decoration: none;
      font-weight: 600;
      margin: 25px 0;
      text-align: center;
      box-shadow: 0 4px 10px rgba(199, 0, 54, 0.2);
    }
    .card {
      background-color: #f4f4f5;
      border-radius: 8px;
      padding: 24px;
      margin: 24px 0;
      border: 1px solid #e4e4e7;
    }
    .otp-code {
      font-size: 32px;
      font-weight: 700;
      color: #c70036;
      letter-spacing: 6px;
      text-align: center;
      padding: 16px;
      background-color: #ffffff;
      border: 2px dashed #c70036;
      border-radius: 8px;
      margin: 20px auto;
      max-width: 220px;
    }
    .info-list {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .info-list li {
      margin-bottom: 12px;
      border-bottom: 1px dashed #e4e4e7;
      padding-bottom: 10px;
    }
    .info-list li:last-child {
      margin-bottom: 0;
      border-bottom: none;
      padding-bottom: 0;
    }
    .info-label {
      font-weight: 600;
      color: #565656;
      display: inline-block;
      width: 150px;
    }
    .info-val {
      color: #212121;
      font-weight: 500;
    }
  </style>
</head>
<body>
  <div class="wrapper">
    <div class="container">
      <div class="header">
        <h1>TheSmartBills</h1>
      </div>
      <div class="content">
        ${bodyContent}
      </div>
      <div class="footer">
        <p>This is an automated message from TheSmartBills platform.</p>
        <p>&copy; ${year} TheSmartBills. All rights reserved.</p>
      </div>
    </div>
  </div>
</body>
</html>`;
}

export function getRestaurantRequestReceivedTemplate(
  name: string,
  restaurantName: string,
  email: string,
  phone: string,
  city?: string,
  state?: string,
  message?: string,
): string {
  const content = `
    <h2>Hello ${name},</h2>
    <p>Thank you for submitting your request for early access for <strong>${restaurantName}</strong> on TheSmartBills platform!</p>
    <p>Our team is currently reviewing your application. We will verify the details and contact you with setup instructions within 24-48 business hours.</p>
    
    <div class="card">
      <h3 style="margin-top: 0; color: #212121; font-size: 16px; border-bottom: 2px solid #c70036; padding-bottom: 8px; display: inline-block;">Submitted Request Details</h3>
      <ul class="info-list" style="margin-top: 15px;">
        <li>
          <span class="info-label">Restaurant Name</span>
          <span class="info-val">${restaurantName}</span>
        </li>
        <li>
          <span class="info-label">Contact Person</span>
          <span class="info-val">${name}</span>
        </li>
        <li>
          <span class="info-label">Email Address</span>
          <span class="info-val">${email}</span>
        </li>
        <li>
          <span class="info-label">Phone Number</span>
          <span class="info-val">${phone}</span>
        </li>
        ${city || state ? `
        <li>
          <span class="info-label">Location</span>
          <span class="info-val">${[city, state].filter(Boolean).join(', ')}</span>
        </li>
        ` : ''}
        ${message ? `
        <li>
          <span class="info-label">Message</span>
          <span class="info-val">${message}</span>
        </li>
        ` : ''}
      </ul>
    </div>

    <p>We appreciate your interest in partner portal, and look forward to scaling your restaurant operations with intelligent billing solutions.</p>
  `;
  return getBaseTemplate(`Request Received - ${restaurantName}`, content);
}

export function getRestaurantRequestApprovedTemplate(name: string, restaurantName: string): string {
  const content = `
    <h2>Welcome to TheSmartBills!</h2>
    <p>Hello ${name},</p>
    <p>We are absolutely thrilled to inform you that your early access request for <strong>${restaurantName}</strong> has been approved!</p>
    
    <div class="card" style="border-left: 4px solid #c70036;">
      <p style="margin: 0; font-size: 15px; font-weight: 500;">
        Our dedicated onboarding team will reach out to you within the next <strong>12 hours</strong> to complete the system configuration and perform the setup for your restaurant.
      </p>
    </div>

    <p>If you have any urgent questions, please feel free to reply directly to this email.</p>
  `;
  return getBaseTemplate(`Request Approved - ${restaurantName}`, content);
}

export function getRestaurantRequestDeclinedTemplate(name: string, restaurantName: string): string {
  const content = `
    <h2>Update on your Early Access Request</h2>
    <p>Hello ${name},</p>
    <p>Thank you for your interest in TheSmartBills and for requesting early access for <strong>${restaurantName}</strong>.</p>
    <p>After reviewing your submission details, we regret to inform you that we are unable to approve your request at this time.</p>
    
    <div class="card" style="border-left: 4px solid #c70036;">
      <p style="margin: 0; font-size: 15px; font-weight: 500;">
        Your request did not meet our onboarding criteria at this time. If you would like to provide more information or believe this is an error, please reply to this email to contact our team.
      </p>
    </div>

    <p>Thank you again for your time and interest.</p>
  `;
  return getBaseTemplate(`Request Update - ${restaurantName}`, content);
}

export function getPasswordResetOtpTemplate(otp: string): string {
  const content = `
    <h2>Password Reset Request</h2>
    <p>We received a request to reset your password. Use the following security verification code to authorize the change:</p>
    <div class="otp-code">${otp}</div>
    <p>This code is valid for <strong>10 minutes</strong>. If you did not request this code, you can safely ignore this email; your credentials remain secure.</p>
  `;
  return getBaseTemplate('Password Reset Request', content);
}

export function getAccountCreatedTemplate(
  email: string,
  plainPassword?: string,
  orgName?: string,
  outletName?: string,
): string {
  const content = `
    <h2>Account Created Successfully</h2>
    <p>Welcome! Your login credentials and assignment details have been generated for <strong>TheSmartBills</strong>.</p>
    
    <div class="card">
      <h3 style="margin-top: 0; color: #212121; font-size: 16px; border-bottom: 2px solid #c70036; padding-bottom: 8px; display: inline-block;">Login Credentials</h3>
      <ul class="info-list" style="margin-top: 15px;">
        <li>
          <span class="info-label">Email Address</span>
          <span class="info-val">${email}</span>
        </li>
        <li>
          <span class="info-label">Password</span>
          <span class="info-val">${plainPassword ? plainPassword : '(Use your pre-configured password)'}</span>
        </li>
      </ul>
    </div>

    ${orgName || outletName ? `
    <div class="card">
      <h3 style="margin-top: 0; color: #212121; font-size: 16px; border-bottom: 2px solid #c70036; padding-bottom: 8px; display: inline-block;">Assignment Details</h3>
      <ul class="info-list" style="margin-top: 15px;">
        ${orgName ? `
        <li>
          <span class="info-label">Organization</span>
          <span class="info-val">${orgName}</span>
        </li>
        ` : ''}
        ${outletName ? `
        <li>
          <span class="info-label">Assigned Outlet</span>
          <span class="info-val">${outletName}</span>
        </li>
        ` : ''}
      </ul>
    </div>
    ` : ''}
    
    <p>Please secure your login details and keep this email for your records.</p>
  `;
  return getBaseTemplate('Account Created - TheSmartBills', content);
}

export function getCustomerLoginOtpTemplate(otp: string): string {
  const content = `
    <h2>Customer Login Verification</h2>
    <p>Use the following secure One-Time Password (OTP) to log in to your account:</p>
    <div class="otp-code">${otp}</div>
    <p>This code is valid for <strong>10 minutes</strong>. Do not share this OTP with anyone.</p>
  `;
  return getBaseTemplate('Login Verification Code', content);
}

