// Real people added at the company's request (not demo data). Used by the seed and a one-time data migration.
// They sign in with a temporary password that HR or a Super Admin issues (never the shared demo password).

export const ENTITIES = [
  { id: 'ent_st', code: 'ST', name: 'Silver Touch', shortName: 'Silver Touch' },
  { id: 'ent_stg', code: 'STG', name: 'Silver Touch Green', shortName: 'Silver Touch Green' },
] as const;

export const COMPANY_PEOPLE = [
  {
    code: 'STG001',
    name: 'Shubham Thakkar',
    email: 'shubham.thakkar@silvertouchgreen.com',
    dept: 'Branding & Marketing',
    title: 'Head, Branding & Marketing',
    roles: ['Super Admin', 'Manager', 'Employee'],
  },
  {
    code: 'STG002',
    name: 'Shruti Rawal',
    email: 'hr@silvertouchgreen.com',
    dept: 'HR & Admin',
    title: 'Manager, HR & Admin',
    roles: ['HR Admin', 'Manager', 'Employee'],
  },
  {
    code: 'STG003',
    name: 'Shahil Singh',
    email: 'shahil.singh@silvertouchgreen.com',
    dept: 'Strategy & Analytics',
    title: 'Head, Strategy & Analytics',
    roles: ['Director', 'Employee'],
  },
] as const;

export const COMPANY_PEOPLE_JOINED = '2026-12-01';
