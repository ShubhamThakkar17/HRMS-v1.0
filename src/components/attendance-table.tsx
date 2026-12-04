import type { CalendarDay } from '@/server/services/attendance';
import { fmtShort, fmtWeekday, istTime } from '@/lib/dates';
import { fmtDistance } from '@/lib/geo';
import { METHOD_LABEL, countsAsPresent } from '@/lib/attendance-rules';
import { summariseMonth } from '@/lib/penalties';
import { DayPill, Pill, Table } from './ui';

type FlagDay = Pick<
  CalendarDay,
  'status' | 'late' | 'lateMin' | 'earlyLeave' | 'earlyMin' | 'missingPunch' | 'shortfall'
>;

function mins(m: number | null) {
  if (!m) return '';
  return m >= 60 ? ` ${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}` : ` ${m}m`;
}

/** The policy flags on a worked day, worded the same way as HR's monthly summary columns. */
export function dayFlags(d: FlagDay): string[] {
  if (!countsAsPresent(d.status)) return [];
  const out: string[] = [];
  if (d.late) out.push(`Late${mins(d.lateMin)}`);
  if (d.earlyLeave) out.push(`Left early${mins(d.earlyMin)}`);
  if (d.shortfall) out.push('Short of hours');
  if (d.missingPunch) out.push('No check-out');
  return out;
}

/** Worked, but with a late mark, early leaving, short hours or a missing punch. */
export function irregular(d: FlagDay): boolean {
  return d.status === 'SHORT' || dayFlags(d).length > 0;
}

/** Chips beside the status pill. A late day's pill already says "Late", so it carries the minutes instead. */
export function DayFlags({ day }: { day: FlagDay }) {
  const f = dayFlags(day).filter((x) => !(day.status === 'LATE' && x.startsWith('Late')));
  if (!f.length) return null;
  return (
    <span className="ml-1 inline-flex flex-wrap gap-1 align-middle">
      {f.map((x) => (
        <Pill key={x} tone="warn" dot={false}>
          {x}
        </Pill>
      ))}
    </span>
  );
}

export function whereLabel(
  d: Pick<CalendarDay, 'officeId' | 'remote' | 'flagged' | 'distanceM' | 'inMethod' | 'zoneName'> & {
    inFlagged?: boolean;
  },
  offices: Map<string, string>,
) {
  if (!d.inMethod) return null;
  if (d.officeId)
    return `${offices.get(d.officeId) ?? 'Office'}${d.distanceM ? ` · ${fmtDistance(d.distanceM)}` : ''}`;
  if (d.zoneName) return `${d.zoneName}${d.distanceM ? ` · ${fmtDistance(d.distanceM)}` : ''}`;
  if (d.inMethod === 'WEB') return 'No location';
  if (d.inMethod === 'HR' || d.inMethod === 'REGULARISED') return 'Not recorded';
  const outside = d.inFlagged ?? d.flagged;
  return `${outside ? 'Outside work area' : 'Remote'}${d.distanceM != null ? ` · ${fmtDistance(d.distanceM)} from office` : ''}`;
}

/** Where the check-out happened, shown only when it differs from the check-in or raised the flag (QA-07). */
export function outWhereLabel(d: CalendarDay, offices: Map<string, string>) {
  const o = d.out;
  if (!o || !d.outMethod || d.outMethod === 'HR' || d.outMethod === 'REGULARISED') return null;
  const sameSite = (o.officeId && o.officeId === d.officeId) || (o.zoneName && o.zoneName === d.zoneName);
  if (sameSite && !o.flagged) return null;
  const place = o.officeId
    ? `${offices.get(o.officeId) ?? 'Office'}${o.distanceM ? ` · ${fmtDistance(o.distanceM)}` : ''}`
    : o.zoneName
      ? `${o.zoneName}${o.distanceM ? ` · ${fmtDistance(o.distanceM)}` : ''}`
      : `${o.flagged ? 'Outside work area' : 'Remote'}${o.distanceM != null ? ` · ${fmtDistance(o.distanceM)} from office` : ''}`;
  return place;
}

export function AttendanceTable({
  days,
  offices,
  showFace = false,
}: {
  days: CalendarDay[];
  offices: Map<string, string>;
  showFace?: boolean;
}) {
  return (
    <Table
      rows={days.length}
      head={['Date', 'Status', 'In', 'Out', '#Hours', 'Method', 'Where', ...(showFace ? ['#Face'] : [])]}
    >
      {days.map((d) => (
        <tr
          key={d.date}
          className={['WEEKEND', 'UPCOMING', 'NOT_JOINED'].includes(d.status) ? 'text-muted' : ''}
        >
          <td className="whitespace-nowrap">
            <span className="inline-block w-9 text-muted">{fmtWeekday(d.date)}</span>
            {fmtShort(d.date)}
          </td>
          <td>
            <DayPill
              status={d.status}
              label={
                d.status === 'HOLIDAY'
                  ? d.holidayName
                  : d.status === 'LATE' && d.lateMin
                    ? `Late${mins(d.lateMin)}`
                    : undefined
              }
            />
            <DayFlags day={d} />
          </td>
          <td className="font-mono">{d.firstIn ? istTime(d.firstIn) : ''}</td>
          <td className="font-mono">{d.lastOut ? istTime(d.lastOut) : ''}</td>
          <td className="num">{d.hours ?? ''}</td>
          <td>
            {d.inMethod ? METHOD_LABEL[d.inMethod] : ''}
            {d.outMethod && d.outMethod !== d.inMethod ? ` / ${METHOD_LABEL[d.outMethod]}` : ''}
          </td>
          <td>
            <WhereCell day={d} offices={offices} />
          </td>
          {showFace ? <td className="num">{d.faceScore ?? ''}</td> : null}
        </tr>
      ))}
    </Table>
  );
}

function WhereCell({ day: d, offices }: { day: CalendarDay; offices: Map<string, string> }) {
  const inWhere = whereLabel(d, offices);
  const outWhere = outWhereLabel(d, offices);
  const inFlag = d.inFlagged ?? (d.flagged && !d.out?.flagged);
  if (!outWhere)
    return (
      <>
        {inWhere} {d.flagged ? <Pill tone="bad">Flagged</Pill> : null}
      </>
    );
  return (
    <div className="grid gap-0.5">
      <span>
        <span className="text-muted">In:</span> {inWhere} {inFlag ? <Pill tone="bad">Flagged</Pill> : null}
      </span>
      <span>
        <span className="text-muted">Out:</span> {outWhere}{' '}
        {d.out?.flagged ? <Pill tone="bad">Flagged</Pill> : null}
      </span>
    </div>
  );
}

/**
 * Month counts for a person. Uses the same counting as HR's monthly summary, penalties and payroll
 * (summariseMonth), so an employee never sees a different figure from HR (QA-02).
 */
export function summarise(days: CalendarDay[]) {
  const m = summariseMonth(days);
  let onTime = 0;
  let irregularDays = 0;
  for (const d of days) {
    if (!countsAsPresent(d.status)) continue;
    if (irregular(d)) irregularDays++;
    else onTime++;
  }
  return { ...m, onTime, irregular: irregularDays };
}
