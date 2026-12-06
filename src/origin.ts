export function isAllowedOrigin(origin: string | null | undefined, allowedOrigins: readonly string[]): boolean {
  if (!origin) return false
  return allowedOrigins.includes(origin)
}
