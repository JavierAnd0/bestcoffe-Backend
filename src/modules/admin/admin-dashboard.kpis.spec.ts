import { AdminDashboardService } from './admin-dashboard.service';

// 30 de noviembre, 8 p. m. en Bogotá = 1 de diciembre, 01:00 UTC. Si el servidor
// usara su propio día (UTC), "hoy" ya sería 1 de diciembre y el mes, diciembre.
const EVENING_IN_BOGOTA = new Date('2026-12-01T01:00:00Z');

function build() {
  const aggregate = jest.fn().mockResolvedValue({
    _sum: { totalCents: 0 },
    _count: 0,
  });
  const prisma = {
    order: { aggregate },
    subscription: { count: jest.fn().mockResolvedValue(0) },
    productVariant: { count: jest.fn().mockResolvedValue(0) },
  };
  return { service: new AdminDashboardService(prisma as never), aggregate };
}

/** Ventana `createdAt` de la llamada n-ésima a `order.aggregate`. */
function window(aggregate: jest.Mock, n: number): unknown {
  const calls = aggregate.mock.calls as [{ where: { createdAt: unknown } }][];
  return calls[n][0].where.createdAt;
}

describe('AdminDashboardService · días de Colombia', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(EVENING_IN_BOGOTA);
  });
  afterEach(() => jest.useRealTimers());

  it('getKpis cuenta hoy, ayer y el mes en hora de Bogotá', async () => {
    const { service, aggregate } = build();
    const kpis = await service.getKpis('t1');

    expect(window(aggregate, 0)).toEqual({
      gte: new Date('2026-11-30T05:00:00Z'),
    });
    expect(window(aggregate, 1)).toEqual({
      gte: new Date('2026-11-29T05:00:00Z'),
      lt: new Date('2026-11-30T05:00:00Z'),
    });
    expect(window(aggregate, 2)).toEqual({
      gte: new Date('2026-11-01T05:00:00Z'),
    });
    expect(kpis[1].hint).toBe('acumulado noviembre');
  });

  it('getSales termina en el día de hoy de Bogotá', async () => {
    const { service, aggregate } = build();
    await service.getSales('t1', 2);

    expect(window(aggregate, 0)).toEqual({
      gte: new Date('2026-11-29T05:00:00Z'),
      lt: new Date('2026-11-30T05:00:00Z'),
    });
    expect(window(aggregate, 1)).toEqual({
      gte: new Date('2026-11-30T05:00:00Z'),
      lt: new Date('2026-12-01T05:00:00Z'),
    });
  });
});
