export function financialYear(now = new Date()) {
  const local = new Date(now.getTime() + 330 * 60000);
  return local.getUTCFullYear() - (local.getUTCMonth() < 3 ? 1 : 0);
}
