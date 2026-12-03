import { JwtService } from '@nestjs/jwt';
import type { ConfigService } from '@nestjs/config';
import type { PrismaService } from '../../prisma/prisma.service';
import type { MailService } from '../mail/mail.service';
import type { MfaService } from './mfa.service';
import { AuthService } from './auth.service';

const SECRET = 'test-secret-refresh';
const OWNER = 'root@plataforma.co';

function setup(
  user: unknown = {
    id: 'u1',
    email: 'dueno@roma.co',
    _count: { memberships: 1 },
  },
) {
  const jwt = new JwtService({ secret: SECRET });
  const prisma = { user: { findUnique: jest.fn().mockResolvedValue(user) } };
  const config = {
    get: jest.fn((k: string) =>
      k === 'jwt.secret'
        ? SECRET
        : k === 'platformOwnerEmail'
          ? OWNER
          : undefined,
    ),
  };
  const service = new AuthService(
    prisma as unknown as PrismaService,
    jwt,
    config as unknown as ConfigService,
    {} as MailService,
    {} as MfaService,
  );
  const session = (extra: Record<string, unknown> = {}, expiresIn = '7d') =>
    jwt.signAsync(
      { sub: 'u1', email: 'dueno@roma.co', type: 'operator', ...extra },
      { expiresIn: expiresIn as '7d' },
    );
  return { jwt, prisma, service, session };
}

describe('AuthService.refreshSession', () => {
  it('emite una sesión nueva de 7 días desde ahora', async () => {
    const { jwt, service, session } = setup();
    const { accessToken } = await service.refreshSession(await session());
    const p = await jwt.verifyAsync<{ type: string; exp: number; iat: number }>(
      accessToken,
    );
    expect(p).toMatchObject({ sub: 'u1', type: 'operator' });
    expect(p.exp - p.iat).toBe(7 * 24 * 60 * 60);
    expect(p).not.toHaveProperty('mfa');
  });

  it('conserva la marca de 2FA', async () => {
    const { jwt, service, session } = setup();
    const { accessToken } = await service.refreshSession(
      await session({ mfa: true }),
    );
    expect(await jwt.verifyAsync(accessToken)).toMatchObject({ mfa: true });
  });

  it('no renueva la impersonación (marca imp)', async () => {
    const { service, session } = setup();
    await expect(
      service.refreshSession(await session({ mfa: true, imp: true }, '2h')),
    ).rejects.toThrow('no se puede renovar');
  });

  it('no renueva una sesión corta sin marca (impersonación anterior)', async () => {
    const { service, session } = setup();
    await expect(
      service.refreshSession(await session({ mfa: true }, '2h')),
    ).rejects.toThrow('no se puede renovar');
  });

  it('no renueva otros tipos de token', async () => {
    const { service, session } = setup();
    await expect(
      service.refreshSession(await session({ type: 'mfa_pending' })),
    ).rejects.toThrow('no se puede renovar');
  });

  it('no renueva a quien ya no es miembro de ninguna tienda', async () => {
    const { service, session } = setup({
      id: 'u1',
      email: 'dueno@roma.co',
      _count: { memberships: 0 },
    });
    await expect(service.refreshSession(await session())).rejects.toThrow(
      'no se puede renovar',
    );
  });

  it('renueva al dueño de la plataforma aunque no tenga tiendas', async () => {
    const { service, session } = setup({
      id: 'u1',
      email: OWNER,
      _count: { memberships: 0 },
    });
    await expect(
      service.refreshSession(await session({ email: OWNER, mfa: true })),
    ).resolves.toHaveProperty('accessToken');
  });

  it('rechaza un token vencido o mal firmado', async () => {
    const { service } = setup();
    const ajeno = await new JwtService({ secret: 'otro' }).signAsync(
      { sub: 'u1', email: 'x', type: 'operator' },
      { expiresIn: '7d' },
    );
    await expect(service.refreshSession(ajeno)).rejects.toThrow('inválido');
  });
});
