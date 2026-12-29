import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function onboard(db: Client, orgId: string, email: string, role: string) {
  if (!uuid.test(orgId) || !/^[a-z0-9.!#$%&'*+/=?^_{|}~-]+@example\.test$/i.test(email) ||
      email.length > 254 || !['member', 'author'].includes(role)) throw new Error('Invalid synthetic onboarding request');
  await db.query('BEGIN');
  try {
    await db.query("SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='15s'");
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [orgId + ':' + email.toLowerCase()]);
    const { rows: [org] } = await db.query('SELECT active FROM venture_data.organizations WHERE org_id=$1 FOR SHARE', [orgId]);
    if (!org?.active) throw new Error('Organisation is unavailable');
    const { rows: users } = await db.query(
      "SELECT id FROM auth.users WHERE lower(email)=lower($1) AND email_confirmed_at IS NOT NULL AND deleted_at IS NULL AND is_anonymous=false AND (banned_until IS NULL OR banned_until < clock_timestamp()) FOR SHARE",
      [email],
    );
    if (users.length !== 1) throw new Error('A confirmed active synthetic Auth user is required');
    const subject = users[0].id;
    await db.query("INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES($1,$2,clock_timestamp()+interval '1 day') ON CONFLICT(auth_subject) DO NOTHING", [randomUUID(), subject]);
    const { rows: [person] } = await db.query('SELECT person_id,active,eligible_until>clock_timestamp() AS eligible FROM venture_data.people WHERE auth_subject=$1 FOR UPDATE', [subject]);
    if (!person?.active || !person.eligible) throw new Error('Person is inactive or ineligible');
    const created = await db.query('INSERT INTO venture_data.org_members(org_id,person_id,active,can_author) VALUES($1,$2,true,false) ON CONFLICT DO NOTHING RETURNING person_id', [orgId, person.person_id]);
    const { rows: [member] } = await db.query('SELECT active,can_author FROM venture_data.org_members WHERE org_id=$1 AND person_id=$2 FOR UPDATE', [orgId, person.person_id]);
    if (!member?.active) throw new Error('Membership is inactive');
    if (created.rowCount) await db.query("INSERT INTO venture_audit.onboarding_events(org_id,person_id,operator_name,action) VALUES($1,$2,session_user,'member_added')", [orgId, person.person_id]);
    if (role === 'author' && !member.can_author) {
      await db.query('UPDATE venture_data.org_members SET can_author=true WHERE org_id=$1 AND person_id=$2', [orgId, person.person_id]);
      await db.query("INSERT INTO venture_audit.onboarding_events(org_id,person_id,operator_name,action) VALUES($1,$2,session_user,'author_granted')", [orgId, person.person_id]);
    }
    await db.query('COMMIT');
    return { personId: person.person_id, membership: created.rowCount ? 'created' : 'existing', author: role === 'author' || member.can_author };
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
}
