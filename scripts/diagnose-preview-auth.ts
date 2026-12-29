import { createClient } from '@supabase/supabase-js';
import { syntheticAuthOrigin } from './synthetic-config.ts';

if (process.env.VENTURE_SUPABASE_URL !== syntheticAuthOrigin || !process.env.VENTURE_SUPABASE_PUBLISHABLE_KEY ||
    !process.env.VENTURE_PREVIEW_EMAIL?.startsWith('preview-') || !process.env.VENTURE_PREVIEW_PASSWORD) {
  throw new Error('Expected the dedicated synthetic preview configuration');
}
const { auth } = createClient(syntheticAuthOrigin, process.env.VENTURE_SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(6000) }) },
});
const result = await auth.signInWithPassword({ email: process.env.VENTURE_PREVIEW_EMAIL, password: process.env.VENTURE_PREVIEW_PASSWORD });
if (result.error) {
  console.log(`Synthetic preview Auth returned status ${result.error.status ?? 'unknown'} and code ${result.error.code ?? 'unknown'}.`);
  process.exitCode = 1;
} else {
  console.log('Synthetic preview password authentication succeeded.');
  await auth.signOut({ scope: 'local' });
}
