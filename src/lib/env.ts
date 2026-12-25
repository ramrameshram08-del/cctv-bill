import { z } from 'zod'

const EnvSchema = z.object({
  VITE_SUPABASE_URL: z.string().url().optional().or(z.literal('')),
  VITE_SUPABASE_ANON_KEY: z.string().min(10).optional().or(z.literal('')),
  VITE_APP_ENV: z.string().optional(),
})

const parsed = EnvSchema.safeParse({
  VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL ?? '',
  VITE_SUPABASE_ANON_KEY: import.meta.env.VITE_SUPABASE_ANON_KEY ?? '',
  VITE_APP_ENV: import.meta.env.VITE_APP_ENV ?? 'development',
})

const url = parsed.success ? (parsed.data.VITE_SUPABASE_URL ?? '') : ''
const anonKey = parsed.success ? (parsed.data.VITE_SUPABASE_ANON_KEY ?? '') : ''

// Never allow accidental placeholders or empty values to silently hit broken hosts
const looksConfigured =
  Boolean(url) &&
  Boolean(anonKey) &&
  !url.includes('YOUR_PROJECT_REF') &&
  !anonKey.includes('YOUR_SUPABASE')

export const env = {
  supabaseUrl: url,
  supabaseAnonKey: anonKey,
  appEnv: parsed.success ? (parsed.data.VITE_APP_ENV ?? 'development') : 'development',
  isSupabaseConfigured: looksConfigured,
}
