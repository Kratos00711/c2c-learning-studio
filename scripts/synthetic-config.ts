const projectRef = 'rqkdjrgeiykuftpykakq';
const poolerHost = 'aws-1-eu-central-1.pooler.supabase.com';

export const syntheticAuthOrigin = 'https://' + projectRef + '.supabase.co';

export function syntheticAdminConfig() {
  if (process.env.VENTURE_SUPABASE_URL !== syntheticAuthOrigin ||
      !process.env.VENTURE_DATABASE_CA) throw new Error('Synthetic Auth URL and CA are required');
  const url = new URL(process.env.VENTURE_STAGING_ADMIN_URL ?? '');
  if (url.protocol !== 'postgresql:' || url.hostname !== poolerHost || url.port !== '5432' ||
      url.pathname !== '/postgres' || url.username !== 'postgres.' + projectRef ||
      !url.password || url.search || url.hash) throw new Error('Wrong synthetic project or session pooler URL');
  return {
    host: poolerHost, port: 5432, user: url.username, password: decodeURIComponent(url.password), database: 'postgres',
    ssl: { ca: process.env.VENTURE_DATABASE_CA, rejectUnauthorized: true },
    connectionTimeoutMillis: 6_000, query_timeout: 25_000, keepAlive: true, keepAliveInitialDelayMillis: 10_000,
  };
}

export function syntheticGatewayUrl(password: string) {
  return 'postgresql://venture_gateway.' + projectRef + ':' + password + '@' + poolerHost + ':6543/postgres';
}

export function syntheticGatewayPassword(value: string) {
  const match = value.match(/^postgresql:\/\/venture_gateway\.[a-z0-9]+:([\w-]{43})@[^/]+\/postgres$/);
  const password = match?.[1];
  if (!password || value !== syntheticGatewayUrl(password)) throw new Error('Unexpected synthetic gateway credential');
  return password;
}
