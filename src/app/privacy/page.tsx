import Link from 'next/link';
import { Logo } from '@/components/logo';

export const metadata = { title: 'Privacy notice' };

export default function Privacy() {
  return (
    <div className="mx-auto grid max-w-3xl gap-5 px-4 py-10">
      <div>
        <Logo tone="colour" className="h-9 w-auto" />
        <h1 className="mt-2">HRMS privacy notice</h1>
        <p className="mt-1 text-muted">
          Version location-v2 / face-v2 / tracking-v1, November 2026. Written with India’s Digital Personal
          Data Protection Act, 2023 and the DPDP Rules, 2025 in mind. This notice is not legal advice; the
          company’s legal team should review it.
        </p>
      </div>
      <section className="card grid gap-2">
        <h2>What we collect and why</h2>
        <ul className="ml-5 list-disc space-y-1.5">
          <li>
            <b>Employment records</b> (name, contact details, department, manager, join date, CTC) to run HR,
            payroll and approvals.
          </li>
          <li>
            <b>Attendance punches</b>: time and method of each check-in and check-out.
          </li>
          <li>
            <b>Location at punch time</b>: latitude, longitude, GPS accuracy, the matched work site, the
            distance to it, and simple checks for fake-location apps (for example a reported accuracy of
            exactly 0 m, or a jump faster than any vehicle).
          </li>
          <li>
            <b>Live location (field staff only)</b>: if your role is marked as field staff and you agree, your
            phone sends its location, accuracy and battery level every few minutes,{' '}
            <b>only while you are punched in and the HRMS app is open</b>. It stops when you check out. Your
            manager and HR use it to see where the field team is and to review routes. Nobody is tracked off
            duty.
          </li>
          <li>
            <b>Face template</b>, only if you set up Face ID: three to five lists of numbers computed on your
            own device, plus the match score of each punch. No photo is sent to or stored on our servers.
          </li>
          <li>
            <b>Leave, attendance corrections and expense claims</b>, including receipts you upload.
          </li>
        </ul>
      </section>
      <section className="card grid gap-2">
        <h2>How it is protected</h2>
        <ul className="ml-5 list-disc space-y-1.5">
          <li>
            Data is stored in a PostgreSQL database in India. Face templates are encrypted with AES-256-GCM.
          </li>
          <li>
            Each person sees only what their role allows. Every change to HR data is recorded in an audit log.
          </li>
          <li>
            Receipts are visible only to you, your manager, Finance and HR administrators, through links that
            expire after five minutes.
          </li>
          <li>The nightly Google Sheets backup never includes face templates or secrets.</li>
        </ul>
      </section>
      <section className="card grid gap-2">
        <h2>How long we keep it</h2>
        <ul className="ml-5 list-disc space-y-1.5">
          <li>
            Precise punch coordinates are deleted after the retention period set by HR (90 days by default).
            The work site and distance are kept as part of your attendance record.
          </li>
          <li>Live-location history is deleted after its own retention period (90 days by default).</li>
          <li>
            Your face template is kept while you use Face ID and is deleted the moment you withdraw consent.
          </li>
          <li>
            Employment and attendance records are kept as long as employment and statutory record-keeping
            require.
          </li>
        </ul>
      </section>
      <section className="card grid gap-2">
        <h2>Your choices and rights</h2>
        <ul className="ml-5 list-disc space-y-1.5">
          <li>
            Face ID is optional. Without it you can punch with the office code, or with your manager’s
            approval.
          </li>
          <li>
            Field staff can withdraw live-location consent at any time under My profile. Punching still works;
            your manager is told that location sharing is off.
          </li>
          <li>
            Withdraw Face ID consent at any time under My profile; your template is deleted immediately.
          </li>
          <li>
            Download all your data as a file under My profile. Ask HR to correct anything that is wrong.
          </li>
          <li>For questions or grievances, contact the HR team or the company’s grievance officer.</li>
        </ul>
      </section>
      <p>
        <Link href="/">Back to the HRMS</Link>
      </p>
    </div>
  );
}
