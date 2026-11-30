import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { waitUntil } from '@vercel/functions';

/**
 * Dispara revalidación ISR en el front. Tras una mutación admin que afecte al
 * storefront, el API pega a `WEB_REVALIDATE_URL` con un secret compartido y el
 * front ejecuta `revalidateTag(...)`. Fire-and-forget: nunca bloquea la
 * respuesta admin ni la rompe si el front está caído.
 *
 * En Vercel la función puede congelarse apenas sale la respuesta y el aviso
 * quedaría a medias: `waitUntil` la mantiene viva hasta que termine. Fuera de
 * Vercel no hace nada y la promesa corre igual.
 *
 * Convención de tags (debe coincidir con el front):
 *   products            → catálogo
 *   product:<slug>      → PDP
 *   collections         → listado de colecciones
 *   collection:<slug>   → colección
 *   content             → home
 *   settings            → shell del sitio (branding/nombre del tenant)
 *   blog · blog:<slug>  → blog
 *   brew-guides · brew-guide:<slug> → guías de preparación
 *   locations           → sedes físicas (/tiendas)
 *   pages · page:<slug> → páginas editoriales (historia, impacto, sostenibilidad, mayoristas)
 *
 * El front recibe `{ tenantSlug, tags }` y solo invalida la caché de esa tienda.
 */
@Injectable()
export class RevalidationService {
  private readonly logger = new Logger(RevalidationService.name);
  private readonly url?: string;
  private readonly secret?: string;

  constructor(config: ConfigService) {
    this.url = config.get<string>('revalidate.webUrl') || undefined;
    this.secret = config.get<string>('revalidate.secret') || undefined;
  }

  /** Revalida los tags indicados en el front del tenant (por slug). */
  dispatch(tenantSlug: string, tags: string[]): void {
    if (!this.url || tags.length === 0) return;

    const sent = fetch(this.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-revalidate-secret': this.secret ?? '',
        'x-tenant-slug': tenantSlug,
      },
      body: JSON.stringify({ tenantSlug, tags }),
      // Con waitUntil la función espera el aviso: que un front colgado no la
      // retenga más de unos segundos.
      signal: AbortSignal.timeout(5_000),
    })
      .then((res) => {
        if (!res.ok) {
          this.logger.warn(
            `Revalidación respondió ${res.status} para [${tags.join(', ')}]`,
          );
        }
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        this.logger.warn(`No se pudo revalidar el front: ${msg}`);
      });
    waitUntil(sent);
  }
}
