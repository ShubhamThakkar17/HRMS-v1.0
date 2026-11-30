import { NextResponse } from 'next/server';
import { requireUserOrThrow } from '@/server/current-user';
import { apiError } from '@/server/api';
import { requirePermission } from '@/server/rbac';
import { monthSummary } from '@/server/services/policies';
import { toCsv } from '@/lib/csv';
import { businessDate, isValidMonth } from '@/lib/dates';

/** Monthly attendance summary as CSV (feeds payroll). */
export async function GET(req: Request) {
  try {
    const user = await requireUserOrThrow();
    requirePermission(user, 'att.all');
    const m = new URL(req.url).searchParams.get('month') ?? '';
    const ym = isValidMonth(m) ? m : businessDate().slice(0, 7);
    const rows = await monthSummary(ym);
    const csv = toCsv([
      [
        'Month',
        'Emp ID',
        'Name',
        'Department',
        'Policy',
        'Working days',
        'Present',
        'Leave',
        'Absent',
        'Late',
        'Early leaving',
        'Missing punch',
        'Shortage',
        'Hours',
        'Penalty days',
        'From leave',
        'Penalty LOP',
      ],
      ...rows.map((r) => [
        ym,
        r.employee.code,
        r.employee.name,
        r.employee.dept,
        r.policy,
        r.workingDays,
        r.present,
        r.leave,
        r.absent,
        r.late,
        r.earlyLeave,
        r.missingPunch,
        r.shortfall,
        r.hours,
        r.penaltyDays,
        r.fromLeaveDays,
        r.lopDays,
      ]),
    ]);
    return new NextResponse('﻿' + csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="attendance-summary-${ym}.csv"`,
      },
    });
  } catch (e) {
    return apiError(e);
  }
}
