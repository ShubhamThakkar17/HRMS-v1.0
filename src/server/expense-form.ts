import 'server-only';
import { z } from 'zod';
import { formObject } from './action';
import { UserError } from './errors';
import { isISODate } from '@/lib/dates';
import { parseRupeesToPaise } from '@/lib/money';

const date = z.string().refine(isISODate, 'Enter a valid date.');

/** Parse the shared expense form (single claim or trip item). */
export function expenseInput(fd: FormData) {
  const v = z
    .object({
      date,
      category: z.string().min(1, 'Choose a category.'),
      amount: z.string().optional().default(''),
      km: z.string().optional().default(''),
      note: z.string().trim().min(3, 'Describe the expense.').max(500),
    })
    .parse(formObject(fd));
  const km = v.km ? Number(v.km) : null;
  if (km !== null && !(Number.isFinite(km) && km > 0)) throw new UserError('Enter the distance in km.');
  const paise = v.amount ? parseRupeesToPaise(v.amount) : null;
  if (v.amount && paise === null)
    throw new UserError('Enter the amount in rupees, for example 1850 or 1850.50.');
  const receipt = fd.get('receipt');
  return {
    date: v.date,
    category: v.category,
    amountPaise: paise,
    km,
    note: v.note,
    receipt: receipt instanceof File && receipt.size > 0 ? receipt : null,
  };
}
