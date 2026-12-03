import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { signClientIp } from '../crypto/client-ip-signature';
import { TurnstileService, turnstileClientIp } from './turnstile.service';

describe('TurnstileService', () => {
  it('debe permitir la solicitud si TURNSTILE_SECRET_KEY no está configurado (modo dev/fallback)', async () => {
    const configService = {
      get: jest.fn().mockReturnValue(''),
    } as unknown as ConfigService;

    const service = new TurnstileService(configService);
    const result = await service.verifyToken(undefined);

    expect(result).toBe(true);
  });

  it('debe lanzar BadRequestException si está configurado pero falta el token', async () => {
    const configService = {
      get: jest.fn().mockReturnValue('0x4AAAAAASecretKeyDemo'),
    } as unknown as ConfigService;

    const service = new TurnstileService(configService);

    await expect(service.verifyToken('')).rejects.toThrow(BadRequestException);
    await expect(service.verifyToken(null)).rejects.toThrow(
      BadRequestException,
    );
  });
});

describe('turnstileClientIp', () => {
  const secret = 'secreto-de-prueba';
  const prev = process.env.REVALIDATE_SECRET;
  beforeAll(() => (process.env.REVALIDATE_SECRET = secret));
  afterAll(() => (process.env.REVALIDATE_SECRET = prev));

  it('usa la IP firmada que reenvía el front', () => {
    const ts = String(Math.floor(Date.now() / 1000));
    const ip = '181.50.10.20';
    const req = {
      ip: '10.0.0.1',
      headers: {
        'x-client-ip': ip,
        'x-client-ip-ts': ts,
        'x-client-ip-sig': signClientIp(secret, ip, ts),
      },
    } as unknown as Request;
    expect(turnstileClientIp(req)).toBe(ip);
  });

  it('sin firma válida usa la IP de la conexión', () => {
    const req = {
      ip: '10.0.0.1',
      headers: {
        'x-client-ip': '1.2.3.4',
        'x-client-ip-ts': '1',
        'x-client-ip-sig': 'ab',
      },
    } as unknown as Request;
    expect(turnstileClientIp(req)).toBe('10.0.0.1');
  });
});

describe('TurnstileService: mensajes', () => {
  it('pide reintentar con un mensaje claro si falta el token', async () => {
    const service = new TurnstileService({
      get: jest.fn().mockReturnValue('0x4AAAAAASecretKeyDemo'),
    } as unknown as ConfigService);
    await expect(service.verifyToken('')).rejects.toThrow(
      'No pudimos verificar que eres una persona',
    );
  });
});
