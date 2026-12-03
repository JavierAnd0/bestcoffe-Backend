import { BadRequestException } from '@nestjs/common';
import { DiscountType } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import { AdminPromotionsService } from './admin-promotions.service';

const DAY = 24 * 60 * 60 * 1000;
const iso = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();

function setup(existing: Record<string, unknown> | null = null) {
  const prisma = {
    discountCode: {
      findUnique: jest.fn().mockResolvedValue(null),
      findFirst: jest.fn().mockResolvedValue(existing),
      create: jest.fn(({ data }: { data: unknown }) => Promise.resolve(data)),
      update: jest.fn(({ data }: { data: unknown }) => Promise.resolve(data)),
    },
  };
  const service = new AdminPromotionsService(
    prisma as unknown as PrismaService,
  );
  return { prisma, service };
}

const base = { code: 'PRUEBA', type: DiscountType.PERCENTAGE, value: 15 };

describe('AdminPromotionsService: vencimiento', () => {
  it('rechaza crear un cupón que ya venció', async () => {
    const { prisma, service } = setup();
    await expect(
      service.create('t1', { ...base, endsAt: iso(-DAY) }),
    ).rejects.toThrow(
      new BadRequestException('La fecha de vencimiento ya pasó'),
    );
    expect(prisma.discountCode.create).not.toHaveBeenCalled();
  });

  it('crea un cupón que vence en el futuro o sin vencimiento', async () => {
    const { prisma, service } = setup();
    await service.create('t1', { ...base, endsAt: iso(DAY) });
    await service.create('t1', { ...base, code: 'OTRO' });
    expect(prisma.discountCode.create).toHaveBeenCalledTimes(2);
  });

  it('rechaza reprogramar un cupón a una fecha pasada', async () => {
    const { service } = setup({
      id: 'd1',
      ...base,
      startsAt: null,
      endsAt: null,
    });
    await expect(
      service.update('t1', 'd1', { endsAt: iso(-DAY) }),
    ).rejects.toThrow('La fecha de vencimiento ya pasó');
  });

  it('deja desactivar un cupón ya vencido sin tocar su fecha', async () => {
    const { prisma, service } = setup({
      id: 'd1',
      ...base,
      startsAt: null,
      endsAt: new Date(Date.now() - DAY),
    });
    await service.update('t1', 'd1', { active: false });
    expect(prisma.discountCode.update).toHaveBeenCalled();
  });
});
