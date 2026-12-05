/**
 * Comptes démo semés quand DEMO_MODE=true (voir sim-seed.service.ts).
 *
 * Partagés entre plusieurs visiteurs d'une démo publique : leur mot de passe
 * ne doit pas pouvoir être changé depuis l'application, sinon un visiteur
 * bloque la démo pour tous (le reset ne recrée pas un compte existant).
 */
export const DEMO_ACCOUNT_EMAILS = [
  'demo-viewer@terraos.app',
  'demo-operator@terraos.app',
  'demo-admin@terraos.app',
] as const;

export function isDemoModeEnabled(): boolean {
  return process.env.DEMO_MODE === 'true';
}

export function isProtectedDemoAccount(email: string): boolean {
  return isDemoModeEnabled() && (DEMO_ACCOUNT_EMAILS as readonly string[]).includes(email);
}
