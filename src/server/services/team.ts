import 'server-only';
import type { CurrentUser } from '../rbac';

/**
 * Who the Team pages show. People who can see everyone's attendance (att.all: HR, Super Admin, Director)
 * see the whole company; everyone else sees their direct reports. One rule for Team overview, Team
 * attendance and Punch locations, so a Super Admin no longer sees "No one to show" on one page and
 * "Everyone (16)" on the next (QA-11). Live map uses the same rule (see tracking.ts).
 */
export function teamWhere(user: CurrentUser) {
  return user.permissions.has('att.all')
    ? { status: 'ACTIVE' as const, id: { not: user.id } }
    : { status: 'ACTIVE' as const, managerId: user.id };
}

/** Who the page covers, for page leads. */
export function teamScopeLabel(user: CurrentUser) {
  return user.permissions.has('att.all') ? 'Everyone in the company' : 'Your direct reports';
}
