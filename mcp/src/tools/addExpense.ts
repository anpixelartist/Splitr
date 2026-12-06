import { z } from 'zod';
import { EXPENSE_CATEGORIES, type Expense } from '../../../src/types';
import { expenseCategory } from '../../../src/lib/expenseFeed';
import { splitEqually, validateExpense } from '../../../src/lib/settlement';
import { resolveId } from '../../../src/lib/claims';
import { UserFacingError, currencyOf, digitsOf, moneyIn, peopleIn, pickGroup, pickPerson } from '../group';
import { REPEAT_WINDOW_MS, WRITES, bumpActivity, createOnce, run, stableId, timeOf, type RegisterTool } from './common';
import { groupInput } from './groupSummary';

// Saves an expense exactly as the app's addExpense does (GroupContext.tsx):
// the same fields, the same equal split, and the same validateExpense check.

export const registerAddExpense: RegisterTool = (server, { session }) => {
  server.registerTool('add_expense', {
    title: 'Add an expense',
    description:
      'Adds an expense to a Splitr group, like "Add ₹1,200 for dinner in Goa Trip, I paid, split with Priya and Amit". ' +
      'By default the person who asks paid and it is split equally between everyone in the group. ' +
      'Use split_between for an equal split between some people, or exact_shares for set amounts. ' +
      'Confirm the details with the user before calling, and call it once per expense. ' +
      'An identical expense saved by the user in the last 10 minutes is not saved again (the result says so). ' +
      'Expenses can be edited or deleted only in the app.',
    inputSchema: z.object({
      group: groupInput,
      description: z.string().min(1).max(200).describe('What it was for, e.g. "Dinner at the shack".'),
      amount: z.number().positive().describe('The total, in the group\'s currency.'),
      paid_by: z.string().optional().describe('Who paid (a name in the group). Leave out if the user paid.'),
      split_between: z.array(z.string()).optional()
        .describe('Split equally between these people (names; "me" for the user). Leave out for everyone in the group.'),
      exact_shares: z.array(z.object({ person: z.string(), amount: z.number().nonnegative() })).optional()
        .describe('Set amounts per person instead of an equal split. They must add up to the total.'),
      label: z.enum(EXPENSE_CATEGORIES).optional()
        .describe('The expense\'s label, only if the user said or clearly implied it (e.g. "food", "transport"). Leave out otherwise: Splitr then guesses one from the description.'),
      allow_duplicate: z.boolean().optional()
        .describe('Only when the user confirms they really have a second, identical expense within 10 minutes.'),
    }),
    annotations: WRITES,
  }, (args) => run(async () => {
    const group = pickGroup(await session.groups(), args.group);
    const people = peopleIn(group, session.uid, await session.myName());
    const person = (q: string) => pickPerson(people, q, session.uid);
    const digits = digitsOf(group);
    const currency = currencyOf(group);

    const description = args.description.trim();
    if (!description) throw new UserFacingError('Please give a description.');
    if (digits === 0 && !Number.isInteger(args.amount)) throw new UserFacingError(`${currency} amounts are whole numbers.`);
    const amount = Math.round(args.amount * 100) / 100;
    const paidBy = args.paid_by ? person(args.paid_by).id : session.uid;

    let splits: Expense['splits'];
    if (args.exact_shares && args.split_between) {
      throw new UserFacingError('Use either split_between or exact_shares, not both.');
    } else if (args.exact_shares) {
      splits = args.exact_shares
        .map(s => ({ userId: person(s.person).id, amount: Math.round(s.amount * 100) / 100 }))
        .filter(s => s.amount > 0);
    } else {
      const ids = args.split_between ? args.split_between.map(q => person(q).id) : people.map(p => p.id);
      splits = splitEqually(amount, [...new Set(ids)], digits);
    }

    const problem = validateExpense({ amount, paidBy, splits }, people.map(p => p.id), digits);
    if (problem) throw new UserFacingError(problem);

    const money = moneyIn(group);
    const now = Date.now();
    const sharesKey = (s: Expense['splits']) =>
      s.map(x => `${resolveId(group.claims, x.userId)}:${Math.round(x.amount * 100)}`).sort().join(',');
    const alreadySaved = (e: { id?: unknown; createdAt?: unknown }) =>
      `Already saved in ${group.name} at ${timeOf(String(e.createdAt))}: "${description}", ${money(amount)} (expense id ${e.id}). ` +
      'Not saved again. If the user really has a second, identical expense, ask them, then call add_expense again with allow_duplicate: true.';

    // The same expense, added by me in the last 10 minutes: a repeated call
    if (!args.allow_duplicate) {
      const { expenses } = await session.groupData(group);
      const repeat = expenses.find(e => e.createdBy === session.uid
        && Math.abs(now - Date.parse(e.createdAt)) < REPEAT_WINDOW_MS
        && e.description.trim().toLowerCase() === description.toLowerCase()
        && Math.round(e.amount * 100) === Math.round(amount * 100)
        && e.paidBy === resolveId(group.claims, paidBy)
        && sharesKey(e.splits) === sharesKey(splits));
      if (repeat) return alreadySaved(repeat);
    }

    const expense: Expense = {
      // Two identical calls at once get the same id, so only one is saved
      id: args.allow_duplicate
        ? crypto.randomUUID()
        : await stableId([session.uid, group.id, description.toLowerCase(), Math.round(amount * 100), paidBy, sharesKey(splits)], now),
      groupId: group.id,
      description,
      amount,
      paidBy,
      splits,
      // A label the user gave is 'picked'; otherwise the same keyword guess as the app's
      category: args.label ?? expenseCategory(description),
      categorySource: args.label ? 'picked' : 'guessed',
      createdBy: session.uid,
      createdAt: new Date(now).toISOString(),
    };
    const db = await session.db();
    const existing = await createOnce(db, { path: `groups/${group.id}/expenses/${expense.id}`, data: expense });
    if (existing) return alreadySaved(existing);
    await bumpActivity(db, group.id, session.uid, 'expense');

    const name = (id: string) => (id === session.uid ? 'you' : people.find(p => p.id === id)!.name);
    return [
      `Saved in ${group.name}: "${description}", ${money(amount)}, paid by ${name(paidBy)}.`,
      'Shares:',
      ...splits.map(s => `- ${name(s.userId)}: ${money(s.amount)}`),
      `Expense id ${expense.id}. To change or delete it, use the Splitr app.`,
    ].join('\n');
  }));
};
