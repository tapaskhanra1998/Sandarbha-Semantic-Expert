export const ADMIN_EMAILS = [
  'tapasvyoma@gmail.com',
  'tapas.vyoma@gmail.com',
  'tapaskhanra1998@gmail.com',
] as const;

export const PRIMARY_ADMIN_EMAIL = 'tapasvyoma@gmail.com';

export function isAuthorizedAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return (ADMIN_EMAILS as readonly string[]).includes(normalized);
}
