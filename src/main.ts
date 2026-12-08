import { NestFactory, Reflector } from '@nestjs/core';
import { AppModule } from './app.module';
import {
  ClassSerializerInterceptor,
  Logger,
  ValidationPipe,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';

async function bootstrap() {
  const logger = new Logger('Bootstrap');

  const app = await NestFactory.create(AppModule, {
    logger: ['log', 'warn', 'error', 'debug', 'verbose'],
  });

  // Cookie Parser Middleware
  app.use(cookieParser());

  // Security Headers (Helmet)
  app.use(
    helmet({
      crossOriginEmbedderPolicy: false,
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'https:'],
          styleSrc: ["'self'", "'unsafe-inline'"],
        },
      },
    }),
  );

  // CORS Configuration with Credentials Support for HttpOnly Cookies
  app.enableCors({
    origin: true, // Reflect request origin to allow credentials
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-api-key'],
    exposedHeaders: [
      'X-RateLimit-Limit',
      'X-RateLimit-Remaining',
      'X-RateLimit-Reset',
      'Set-Cookie',
    ],
  });

  // Global Prefix
  app.setGlobalPrefix('api/v1');

  // Global Pipes
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      stopAtFirstError: false,
    }),
  );

  // Global Interceptors
  app.useGlobalInterceptors(new ClassSerializerInterceptor(app.get(Reflector)));

  // Config
  const configService = app.get(ConfigService);
  const port = configService.get<number>('port') || 3000;

  // Swagger Documentation Setup
  const config = new DocumentBuilder()
    .setTitle('Restaurant Backend API')
    .setDescription(
      'REST API for the restaurant SaaS platform.\n\n' +
        '**Dual-Token Authentication:**\n' +
        '- **Access Token:** Sent via `Authorization: Bearer <accessToken>` header for protected routes.\n' +
        '- **Refresh Token:** Stored in secure `HttpOnly` cookie (`refreshToken`) for session restoration.\n\n' +
        '**Rate limit:** 60 requests / 60 seconds per IP.',
    )
    .setVersion('1.0')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        name: 'Authorization',
        description: 'Enter JWT Access Token',
        in: 'header',
      },
      'bearer',
    )
    .addCookieAuth('refreshToken', {
      type: 'apiKey',
      in: 'cookie',
      name: 'refreshToken',
      description: 'HttpOnly Refresh Token cookie',
    })
    .addTag('Auth', 'Dual-Token Authentication & Verification')
    .addTag('Restaurant Requests', 'Partner onboarding request collection')
    .addTag('Organizations')
    .addTag('Outlets')
    .addTag('Users')
    .addTag('Menu Items')
    .addTag('Orders')
    .addTag('Pricing (Public)', 'Public launch pricing APIs for marketing site')
    .addTag('Plans', 'Subscription plans management')
    .build();

  const documentFactory = () => SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api/docs', app, documentFactory, {
    swaggerOptions: {
      persistAuthorization: true,
      docExpansion: 'none',
      filter: true,
      showRequestDuration: true,
    },
  });

  // Start Server
  await app.listen(port);
  logger.log(`Application running on: ${await app.getUrl()}`);
  logger.log(`Swagger docs available at: ${await app.getUrl()}/api/docs`);
  logger.log(
    `Environment: ${configService.get<string>('NODE_ENV') ?? 'development'}`,
  );
}
bootstrap().catch((error: unknown) => {
  const logger = new Logger('Bootstrap');
  const message = error instanceof Error ? error.message : String(error);
  logger.error(message);
  process.exit(1);
});
