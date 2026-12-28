import { createServerClient, parseCookieHeader, serializeCookieHeader } from '@supabase/ssr';
import type { NextFunction, Request, Response } from 'express';

export function createSupabaseExpressClient(req: Request, res: Response) {
  const supabaseUrl = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
  const supabaseKey =
    process.env.SUPABASE_PUBLISHABLE_KEY ?? process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!supabaseUrl || !supabaseKey) {
    throw new Error('Missing SUPABASE_URL or SUPABASE_PUBLISHABLE_KEY environment variables.');
  }

  return createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        return parseCookieHeader(req.headers.cookie ?? '').map(({ name, value }) => ({
          name,
          value: value ?? '',
        }));
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value, options }) => {
          res.append('Set-Cookie', serializeCookieHeader(name, value, options));
        });
      },
    },
  });
}

export async function refreshSupabaseSession(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const supabase = createSupabaseExpressClient(req, res);
    await supabase.auth.getUser();
  } catch {
    // Allow request to proceed even if Supabase session refresh fails
  }
  next();
}
