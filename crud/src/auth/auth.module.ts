import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { EmpresasModule } from '../empresas/empresas.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { CaptchaService } from './captcha.service';
import { CodigosService } from './codigos.service';
import { TokensPurgaService } from './tokens-purga.service';
import { JwtStrategy } from './strategies/jwt.strategy';
import { SesionCookiesService } from './sesion-cookies.service';

@Module({
  imports: [PassportModule, JwtModule.register({}), EmpresasModule],
  controllers: [AuthController],
  providers: [
    AuthService,
    CaptchaService,
    CodigosService,
    JwtStrategy,
    TokensPurgaService,
    SesionCookiesService,
  ],
  exports: [AuthService],
})
export class AuthModule {}
