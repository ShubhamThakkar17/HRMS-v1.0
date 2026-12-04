# Employee onboarding in the HRMS

Status: **proposal for review, not built.** It replaces the paper "Employee Onboarding Form" (Silver Touch Green,
four pages plus the document checklist). Build it as Phase 14 of `HRMS_BUILD_PLAN.md` once the decisions at the
end are made. A visual version of this flow (swimlane chart, states, cases) is at
https://claude.ai/artifact/AMmjCzMZBCvd5V23c8j9eY.

## The short answer

Yes. The new joiner fills the form on their phone before Day 1 from a secure link. HR checks each section and
document in the HRMS and sends back only what needs fixing. On Day 1 HR checks the originals and confirms the
joining, and the HRMS turns the case into an employee record with sign-in, leave, ID card, assets and payroll
details already in place. Nobody types the same data twice and nothing is printed except the final PDF for the
personnel file.

## Who takes part

| Who | Role in the HRMS | What they do | What they never see |
| --- | --- | --- | --- |
| New joiner | No login yet: secure link plus a 6-digit code to their personal email | Fills sections 01, 02, 04 to 08 and uploads documents | Other joiners |
| HR | HR Admin, HR Executive (new permission `onboard.manage`) | Opens the case, verifies, confirms joining | |
| Reporting manager | Manager | Gets the joining date, prepares the first week | Bank, PAN, Aadhaar, documents |
| IT and Admin | `assets.manage` | Laptop, SIM and ID card ready before Day 1 | Bank, PAN, Aadhaar, documents |
| Finance | `payroll.view` | Sees CTC, bank and statutory details after verification for payroll set-up | Education and ID documents |
| HRMS | | Reminders, checks, tasks, employee record, PDF, audit log | |

## The seven stages

| # | Stage | Who | Target time | What the HRMS does |
| --- | --- | --- | --- | --- |
| 1 | Offer accepted: HR opens a case | HR | 5 min | Checks the personal email, mobile and later the PAN against current and past staff (re-joiner check) |
| 2 | Invite sent | HRMS | at once | Emails a link valid for 7 days; reminders on day 3 and day 6 |
| 3 | Joiner fills the form | Joiner | within 3 days, about 20 min | Saves every step; checks formats; joiner can stop and continue on another device |
| 4 | HR verifies | HR | 2 working days | Per section and per document: Verified, or Needs a fix with a reason; documents allowed later get a due date |
| 5 | Prepare for Day 1 | IT, Admin, manager, Finance | before Day 1 | Creates tasks; sends the joiner a Day-1 email: time, place, whom to meet, originals to carry |
| 6 | Day 1: joining confirmed | HR | 15 min | Originals ticked; employee record created with code, roles, manager, site, policy, leave, temporary password; filled-form PDF saved |
| 7 | First 90 days | HRMS, HR, manager | | Chases pending documents; probation review reminder; profile changes go through approval |

### Stage details

1. **Open a case.** HR enters the company (Silver Touch or Silver Touch Green), full name, personal email, mobile,
   department, designation, reporting manager, employment type (Permanent, Contractual, Probation), work location
   (a site), expected joining date, annual CTC and attendance policy. This is section 03 of the paper form, so the
   joiner only confirms it.
2. **Invite.** The link opens a page that asks for a code sent to the same email (the existing email sign-in code).
   The link stops working when it expires, when HR resends it or when the case closes.
3. **Fill.** Steps in this order: privacy notice and consent; 01 basic details and photo; 02 emergency contact;
   confirm 03; Fresher or Experienced; 04 previous employment (Experienced only, one or more employers); 05 bank;
   06 statutory; 07 education; documents; 08 declaration; submit. A progress bar shows what is left. "Something is
   wrong in my employment details" sends HR a note instead of letting the joiner edit section 03.
4. **Verify.** HR sees each section beside its document (PAN number beside the PAN card, bank details beside the
   cheque). Any "Needs a fix" sends the joiner one email listing just those items; only those items open for
   editing. The loop repeats until everything is verified or due later.
5. **Prepare.** Tasks appear in the existing places: an asset request for IT and Admin, the ID card print queue
   (the photo is already uploaded), a joining note to the manager, a payroll set-up note to Finance.
6. **Day 1.** HR ticks each original against its upload, confirms the joining date and presses Confirm joining.
   The HRMS creates the employee in one transaction with an audit row: code from the company's series (E… for
   Silver Touch, STG… for Silver Touch Green), the Employee role, manager, site, attendance policy, pro-rata leave
   balances and a temporary password (existing feature). The joiner signs in, sets a password and sets up Face ID
   with consent at the first punch. Assets are handed over with the joiner's acknowledgement (existing feature).
7. **After joining.** Documents due later are chased on their due date and 7 days after. The manager and HR get a
   probation review reminder 30 days before probation ends. Later changes to bank or PAN go through My profile and
   need HR or Finance approval before the next payroll.

## Status of a case

`INVITED → IN_PROGRESS → SUBMITTED → VERIFIED → JOINED`, with `NEEDS_CHANGES` looping back to `SUBMITTED`. Before
`JOINED` a case can end as `WITHDRAWN` (offer declined or backed out, with a reason) or `NO_SHOW` (did not come on
the joining date). An expired link is not a status: HR resends it and the saved draft carries on.

## The paper form, section by section

| Section | Filled by | Checks in the HRMS |
| --- | --- | --- |
| 01 Basic details | Joiner | Name as on PAN; date of birth makes them 18 or over; 10-digit mobile; "same as current address" copies it; photo with one face, cropped to passport ratio, also used for the ID card |
| 02 Emergency contact | Joiner | Contact number differs from the joiner's own; copied to the ID card |
| 03 Employment details | HR, joiner confirms | Manager from the employee list; site from Sites; joining date not in the past |
| 04 Previous employment | Joiner, Experienced only | One row per employer (the paper has one); last working date before the joining date |
| 05 Bank | Joiner | Account number typed twice; IFSC format `AAAA0XXXXXX` fills bank and branch; holder name must match the joiner's name, otherwise HR reviews it |
| 06 Statutory | Joiner | PAN `AAAAA9999A`; UAN 12 digits; ESIC 10 or 17 digits; Aadhaar last 4 digits only |
| 07 Education | Joiner | 10th; 12th or diploma; graduation and post graduation when they apply; passing years in order |
| 08 Declaration | Joiner | Tick, typed full name and an email code: recorded with time, IP and the declaration's version |
| For HR use only | HRMS and HR | Employee ID generated by the HRMS; verified by and HR representative come from the HR user who acted; joining date confirmed; remarks |
| Annexure checklist | Joiner uploads, HR verifies | See the next table |

## Documents

Images or PDFs up to 10 MB each, taken with the phone camera or chosen from files.

| # | Document | Needed from | May come after joining |
| --- | --- | --- | --- |
| 1 | Resume or CV | Everyone | No |
| 2 | Passport-size photograph | Everyone (one image, reused for the ID card) | No |
| 3 | PAN card | Everyone | Only a PAN application acknowledgement, with the PAN before the first payroll |
| 4 | Aadhaar or other identity proof | Everyone; Aadhaar must be the masked copy | No |
| 5 | Address proof | Everyone whose current address differs from the identity proof | Yes |
| 6 | 10th marksheet or certificate | Everyone | No |
| 7 | 12th or diploma marksheet | Everyone | No |
| 8 | Graduation and other certificates | Graduates | Yes: provisional certificate now, final later |
| 9 | Previous offer letter | Experienced | Yes |
| 10 | Relieving letter | Experienced | Yes: often issued on the last working day |
| 11 | Experience letter | Experienced | Yes |
| 12 | Last 3 months' salary slips | Experienced | Yes |
| 13 | Cancelled cheque or bank proof | Everyone | No: salary needs it |
| 14 | UAN or PF details | Previous PF members | Yes |

## Real-life cases and what the HRMS does

### Before Day 1

| Case | What happens |
| --- | --- |
| The joiner only has a phone | Every step is built for a phone; documents are photographed in the form; each step saves |
| They stop halfway or the link expires | The draft is kept; HR presses Resend and they continue where they stopped |
| The personal email has a typo | The invite is never opened; HR corrects the email and resends; the old link stops working |
| Fresher | Section 04, UAN and the experience documents are hidden |
| Still serving notice, no relieving letter yet | Marked "will submit by" a date; joining is not blocked; reminders after joining |
| No PAN yet | PAN application acknowledgement accepted; Finance sees a flag before the first payroll |
| Name differs between documents (marriage, initials, spelling) | HR asks for a supporting document (marriage certificate, gazette or affidavit) and records the name as on PAN for payroll |
| Bank account in someone else's name or joint | Flagged for HR and Finance; the company policy decides (see decisions) |
| Diploma instead of 12th | A choice on the education step |
| Joining date moves | HR edits it; the joiner, manager, IT and Admin get the new date; tasks move with it |
| The joiner backs out | HR marks Withdrawn with a reason; tasks are cancelled; documents are deleted after the retention period |
| A former employee re-joins | The HRMS finds the old record by PAN, email or mobile; HR chooses to reactivate it or start a new one |
| Several people join on the same day | The onboarding board groups cases by status and joining date |
| The joiner works at a plant | The Day-1 email gives the plant's address; their punches are allowed at that site |

### Day 1

| Case | What happens |
| --- | --- |
| The joiner does not come | HR marks No-show: not in headcount, attendance or payroll |
| An original does not match its upload | HR marks that document Needs a fix; HR can still confirm the joining with it pending |
| The laptop is not ready | The asset task shows as overdue to IT and Admin |
| Face ID cannot be set up yet | The joiner punches with the office code until it is done |

### After joining

| Case | What happens |
| --- | --- |
| The relieving letter is late | Reminders on the due date and 7 days later; HR sees a "pending documents" list |
| The bank account changes | Request from My profile with a new cancelled cheque; HR or Finance approves before the next payroll |
| Probation is ending | Reminder to the manager and HR 30 days before; confirm or extend; employment type becomes Permanent |
| Current staff have gaps in their records | HR sends the same form to existing employees; they see only the missing sections, signed in from My profile |

## Privacy and security

- The form opens with a notice: what is collected, why, who sees it and for how long, and asks for consent
  (DPDP Act 2023 and Rules 2025). The consent is stored with its version, like Face ID consent.
- Aadhaar: only the last 4 digits are stored, and the uploaded copy must be the masked Aadhaar. The form explains
  how to download it.
- Bank account number and PAN are encrypted at rest with the existing app key and shown masked (`XXXX1234`) except
  to HR Admin and Finance.
- Documents sit in private storage behind short signed links, like receipts. Managers never see documents, bank
  or statutory details.
- Every view of a document and every change writes an audit row.
- A Withdrawn or No-show case keeps only the name, dates and reason; its documents and personal details are
  deleted after the retention period (suggested 90 days) by the existing retention job.
- The invite link works for one case only, expires after 7 days and needs the email code; code attempts are
  rate-limited.

## Already in the HRMS, and what is new

**Reused:** employee records and roles, companies, sites and attendance policies, email codes, temporary passwords,
private file storage with signed links, ID card photo, blood group and emergency contact with printing, assets with
hand-over acknowledgement, the approvals inbox, the audit log, email notifications, the retention job, leave
balances and the Sheets backup.

**New:**

- `OnboardingCase` (company, status, the section 03 fields, invite token hash and expiry, submitted, verified and
  joined times and people, withdrawn or no-show reason, the employee it became).
- Employee profile fields: date of birth, gender, father's or spouse's name, personal email, current and permanent
  address, employment type, fresher or experienced and years, probation end date.
- `EmergencyContact`, `Education` and `PreviousEmployment` rows; `BankDetail` and `StatutoryDetail` with encrypted
  account number and PAN.
- `EmployeeDocument` (kind, file, status: submitted, verified, needs a fix, due later; due date; note; verified by).
- `Declaration` (version, typed name, time, IP).
- A per-company employee code series (today every new code is `E…`).
- Screens: the HR onboarding board and case page, the joiner's public form, Confirm joining, the filled-form PDF.
- Daily reminders (invite, fixes, due documents, probation) in the existing cron.

## Decisions needed before building

1. Signature: tick plus typed name plus email code (free; recommended), or Aadhaar eSign (paid per signature)?
2. Employee ID: generate it on Day 1 (no gaps when someone does not join; recommended), or at verification as
   the paper form does?
3. Which documents may come after joining, and by when (suggested 30 days)?
4. CTC: entered by HR alone, or checked by Finance too?
5. Background verification: in scope now, and with which agency?
6. Re-joiners: keep their old employee code, or give a new one?
7. Retention for people who do not join: 90 days?
8. May salary go to a joint account or someone else's account?
9. Should current employees fill the form too, to complete their records?
