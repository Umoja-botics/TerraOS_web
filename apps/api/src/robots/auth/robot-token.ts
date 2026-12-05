import { createHash, randomBytes, timingSafeEqual } from 'crypto';

/**
 * Tokens robot → API.
 *
 * Le token clair n'est montré qu'une fois à l'admin ; seul son SHA-256 est
 * stocké. SHA-256 (et non bcrypt) suffit : le token a 256 bits d'entropie,
 * il n'est pas devinable par force brute, et la vérification reste rapide
 * à chaque requête de télémétrie.
 */
export const ROBOT_TOKEN_HEADER = 'x-robot-token';
const TOKEN_PREFIX = 'trt_';

export function generateRobotToken(): string {
  return TOKEN_PREFIX + randomBytes(32).toString('base64url');
}

export function hashRobotToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/** Comparaison en temps constant (évite les attaques par mesure de temps). */
export function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

export type RobotAuthMode = 'required' | 'optional';

/**
 * ROBOT_AUTH=required (défaut) : token obligatoire.
 * ROBOT_AUTH=optional : transition — un robot SANS token configuré est encore
 * accepté (avec avertissement) ; un robot qui a un token doit l'envoyer.
 * Toute autre valeur → required (on ne dégrade jamais par faute de frappe).
 */
export function readRobotAuthMode(raw: string | undefined): RobotAuthMode {
  return raw?.trim().toLowerCase() === 'optional' ? 'optional' : 'required';
}
