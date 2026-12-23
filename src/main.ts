import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ValidationPipe } from '@nestjs/common';
import 'dotenv/config'
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import * as bodyParser from 'body-parser'
import { NestExpressApplication } from '@nestjs/platform-express';
import { assertRequiredSecrets } from './config/required-secrets';
import { allowedOrigins } from './config/allowed-origins';

async function bootstrap() {
  // Before anything listens: signing with an empty key fails open.
  assertRequiredSecrets();

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: false,
  });

  // Rate limiting needs the visitor's IP, not the hosting proxy's.
  app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS || 1));

  const bodyLimit = process.env.REQUEST_BODY_LIMIT || '10mb';

  // Shared with the payment service, which may only send a buyer back to a
  // site on this list.
  const allowed = allowedOrigins();

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true
    })
  )

  app.use(
    bodyParser.json({
      limit: bodyLimit,
      verify: (req: any, _res, buf) => {
        req.rawBody = buf
      }
    })
  )

  app.use(
    bodyParser.urlencoded({
      extended: true,
      limit: bodyLimit,
    }),
  )

  const config = new DocumentBuilder()
    .setTitle('Eventful API')
    .setDescription('API documentation for the Eventful platform')
    .setVersion('1.0')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT'
      },
      'access-token',
    )
    .build()

  const document = SwaggerModule.createDocument(app, config)
  SwaggerModule.setup('api', app, document)

  app.enableCors({
    origin: (origin, callback) => {
      if (!origin || allowed.includes(origin)) {
        callback(null, true);
        return;
      }

      callback(new Error(`CORS blocked for origin: ${origin}`), false);
    },
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Accept', 'Origin', 'X-Requested-With'],
    credentials: true,
    optionsSuccessStatus: 204,
  })

  const port = process.env.PORT || 4000

  console.log('ENV PORT:', process.env.PORT);
  console.log('Final PORT:', port);
  console.log('Allowed CORS origins:', allowed);
  console.log('Request body limit:', bodyLimit);
  await app.listen(port, '0.0.0.0');

  console.log(`App running at ${port}`)
}

bootstrap();
