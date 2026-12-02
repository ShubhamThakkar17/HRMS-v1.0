import 'server-only';
import type { Prisma } from '@prisma/client';
import { db } from '../db';
import type { CurrentUser } from '../rbac';

/** Who the user may decide for: everyone (leave.approve_all), direct reports (approve.team), or nobody. */
function requesterFilter(user: CurrentUser): Prisma.EmployeeWhereInput | null {
  if (user.permissions.has('leave.approve_all')) return { id: { not: user.id } };
  if (user.permissions.has('approve.team')) return { managerId: user.id };
  return null;
}

/** Everything waiting for this person: their team's requests, second approvals, payments and asset requests. */
export async function approvalsInbox(user: CurrentUser) {
  const who = requesterFilter(user);
  const second = user.permissions.has('expense.approve2');
  const pays = user.permissions.has('expense.pay');
  const assets = user.permissions.has('assets.manage');
  const include = { employee: { select: { id: true, code: true, name: true, dept: true, managerId: true } } };
  const tripInclude = {
    ...include,
    _count: { select: { items: true } },
    approver: { select: { name: true } },
  };
  const notMe = { employeeId: { not: user.id } };
  const [
    leaves,
    regs,
    expenses,
    toPay,
    punches,
    trips,
    secondClaims,
    secondTrips,
    tripsToPay,
    assetRequests,
  ] = await Promise.all([
    who
      ? db.leaveRequest.findMany({
          where: { status: 'PENDING', employee: who },
          include,
          orderBy: { from: 'asc' },
        })
      : [],
    who
      ? db.regularisation.findMany({
          where: { status: 'PENDING', employee: who },
          include,
          orderBy: { date: 'asc' },
        })
      : [],
    who
      ? db.expenseClaim.findMany({
          where: { status: 'PENDING', stage: 1, reportId: null, employee: who },
          include,
          orderBy: { date: 'asc' },
        })
      : [],
    pays
      ? db.expenseClaim.findMany({
          where: { status: 'APPROVED', reportId: null, ...notMe },
          include,
          orderBy: { date: 'asc' },
        })
      : [],
    who
      ? db.punch.findMany({
          where: { review: 'PENDING', employee: who },
          include: { ...include, office: { select: { name: true } } },
          orderBy: { at: 'asc' },
        })
      : [],
    who
      ? db.expenseReport.findMany({
          where: { status: 'PENDING', stage: 1, employee: who },
          include: tripInclude,
          orderBy: { from: 'asc' },
        })
      : [],
    second
      ? db.expenseClaim.findMany({
          where: { status: 'PENDING', stage: 2, reportId: null, ...notMe, approverId: { not: user.id } },
          include: { ...include, approver: { select: { name: true } } },
          orderBy: { date: 'asc' },
        })
      : [],
    second
      ? db.expenseReport.findMany({
          where: { status: 'PENDING', stage: 2, ...notMe, approverId: { not: user.id } },
          include: tripInclude,
          orderBy: { from: 'asc' },
        })
      : [],
    pays
      ? db.expenseReport.findMany({
          where: { status: 'APPROVED', ...notMe },
          include: tripInclude,
          orderBy: { from: 'asc' },
        })
      : [],
    assets
      ? db.assetRequest.findMany({
          where: { status: { in: ['PENDING', 'APPROVED'] }, ...notMe },
          include: { ...include, asset: { select: { tag: true, name: true } } },
          orderBy: { createdAt: 'asc' },
        })
      : [],
  ]);
  const count =
    leaves.length +
    regs.length +
    expenses.length +
    toPay.length +
    punches.length +
    trips.length +
    secondClaims.length +
    secondTrips.length +
    tripsToPay.length +
    assetRequests.filter((a) => a.status === 'PENDING').length;
  return {
    leaves,
    regs,
    expenses,
    toPay,
    punches,
    trips,
    secondClaims,
    secondTrips,
    tripsToPay,
    assetRequests,
    count,
  };
}

export async function approvalsCount(user: CurrentUser): Promise<number> {
  const who = requesterFilter(user);
  const notMe = { employeeId: { not: user.id } };
  const second = user.permissions.has('expense.approve2');
  const pays = user.permissions.has('expense.pay');
  const counts = await Promise.all([
    who ? db.leaveRequest.count({ where: { status: 'PENDING', employee: who } }) : 0,
    who ? db.regularisation.count({ where: { status: 'PENDING', employee: who } }) : 0,
    who
      ? db.expenseClaim.count({ where: { status: 'PENDING', stage: 1, reportId: null, employee: who } })
      : 0,
    pays ? db.expenseClaim.count({ where: { status: 'APPROVED', reportId: null, ...notMe } }) : 0,
    who ? db.punch.count({ where: { review: 'PENDING', employee: who } }) : 0,
    who ? db.expenseReport.count({ where: { status: 'PENDING', stage: 1, employee: who } }) : 0,
    second
      ? db.expenseClaim.count({
          where: { status: 'PENDING', stage: 2, reportId: null, ...notMe, approverId: { not: user.id } },
        })
      : 0,
    second
      ? db.expenseReport.count({
          where: { status: 'PENDING', stage: 2, ...notMe, approverId: { not: user.id } },
        })
      : 0,
    pays ? db.expenseReport.count({ where: { status: 'APPROVED', ...notMe } }) : 0,
    user.permissions.has('assets.manage')
      ? db.assetRequest.count({ where: { status: 'PENDING', ...notMe } })
      : 0,
  ]);
  return counts.reduce((a, b) => a + b, 0);
}
