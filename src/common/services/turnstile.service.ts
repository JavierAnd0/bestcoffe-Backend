import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { verifyClientIp } from '../crypto/client-ip-signature';

/** Mensaje para el cliente cuando no se pudo comprobar que es una persona. */
const NOT_VERIFIED =
  'No pudimos verificar que eres una persona. Vuelve a intentarlo.';

/**
 * IP del visitante para Cloudflare. Los formularios de la tienda llegan desde
 * el servidor de Next, así que `req.ip` es la de ese servidor: se usa la IP
 * firmada que reenvía el front y, sin firma válida, la de la conexión.
 */
export function turnstileClientIp(req: Request): string | undefined {
  const v = verifyClientIp(process.env.REVALIDATE_SECRET ?? '', req.headers);
  if (v.valid) return v.ip || undefined;
  return req.ip || undefined;
}

@Injectable()
export class TurnstileService {
  private readonly logger = new Logger(TurnstileService.name);
  private readonly secretKey: string;

  constructor(private readonly config: ConfigService) {
    this.secretKey = this.config.get<string>('turnstile.secretKey') ?? '';
    // Sin clave la verificación se omite: válido en desarrollo, nunca en
    // producción. Se deja constancia en los logs en cada arranque.
    if (!this.secretKey && process.env.NODE_ENV === 'production') {
      this.logger.error(
        'TURNSTILE_SECRET_KEY no está configurada: login, registro, recuperar contraseña y reseñas no tienen captcha.',
      );
    }
  }

  /**
   * Valida el token emitido por el widget de Cloudflare Turnstile en el frontend.
   * Si TURNSTILE_SECRET_KEY no está configurado (ej. desarrollo local), permite el paso
   * para no bloquear la experiencia de desarrollo.
   */
  async verifyToken(
    token?: string | null,
    clientIp?: string | null,
  ): Promise<boolean> {
    if (!this.secretKey) {
      // Entornos sin Turnstile configurado (dev/test/staging previo a Cloudflare)
      return true;
    }

    if (!token || !token.trim()) {
      throw new BadRequestException(NOT_VERIFIED);
    }

    try {
      const formData = new URLSearchParams();
      formData.append('secret', this.secretKey);
      formData.append('response', token.trim());
      if (clientIp) {
        formData.append('remoteip', clientIp);
      }

      const res = await fetch(
        'https://challenges.cloudflare.com/turnstile/v0/siteverify',
        {
          method: 'POST',
          body: formData,
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
          },
        },
      );

      if (!res.ok) {
        this.logger.warn(`Turnstile HTTP error: ${res.status}`);
        throw new BadRequestException(
          'Error comunicándose con el servicio de verificación de Cloudflare',
        );
      }

      const data = (await res.json()) as {
        success: boolean;
        'error-codes'?: string[];
      };

      if (!data.success) {
        this.logger.warn(
          `Validación Turnstile fallida: ${data['error-codes']?.join(', ') ?? 'código desconocido'}`,
        );
        throw new BadRequestException(NOT_VERIFIED);
      }

      return true;
    } catch (err) {
      if (err instanceof BadRequestException) throw err;
      this.logger.error('Error al validar token de Turnstile', err);
      throw new BadRequestException(
        'Error inesperado al validar la seguridad del formulario',
      );
    }
  }
}
