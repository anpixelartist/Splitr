import type { McpServer, CallToolResult } from '@modelcontextprotocol/server';
import { FirestoreError, type Doc, type Firestore, type Write } from '../firestore';
import { FirebaseAuthError } from '../token';
import { UserFacingError } from '../group';
import type { Session } from '../session';
import { formatDate } from '../../../src/lib/money';

export type ToolDeps = { session: Session; now?: () => number };
export type RegisterTool = (server: McpServer, deps: ToolDeps) => void;

/** Read-only tools: safe to call without asking. */
export const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

export const text = (s: string): CallToolResult => ({ content: [{ type: 'text', text: s }] });
const failure = (s: string): CallToolResult => ({ content: [{ type: 'text', text: s }], isError: true });

/** Runs a tool body and turns expected failures into messages the assistant can relay. */
export async function run(body: () => Promise<string>): Promise<CallToolResult> {
  try {
    return text(await body());
  } catch (err) {
    if (err instanceof UserFacingError) return failure(err.message);
    if (err instanceof FirebaseAuthError) {
      return failure(err.permanent
        ? 'Your Splitr sign-in has expired or was revoked. Disconnect and reconnect Splitr in your assistant\'s connector settings.'
        : err.message);
    }
    if (err instanceof FirestoreError && err.permissionDenied) {
      return failure('Splitr refused this: you don\'t have access to that (only group members can see or change a group\'s data).');
    }
    console.error('[splitr-mcp] tool failed', err);
    return failure('Something went wrong talking to Splitr. Please try again.');
  }
}

/** "24 Oct 2026", never 10/24/2026. */
export const day = (v: string | number) => formatDate(v, 'en-GB');

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Tools that change balances: marked destructive so assistants always check with the user first. */
export const WRITES = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false } as const;

// ─── Saving once ─────────────────────────────────────────────────────────────
// Assistants and their connections sometimes send the same call twice (a
// retry after a timeout, or two identical calls at once). Writes get an id
// made from what they save plus a 10-minute window, so a repeat lands on the
// same document, and Firestore refuses to create it twice.

export const REPEAT_WINDOW_MS = 10 * 60 * 1000;

/** The same parts within the same 10 minutes give the same id. */
export async function stableId(parts: unknown[], now: number): Promise<string> {
  const data = new TextEncoder().encode(JSON.stringify([...parts, Math.floor(now / REPEAT_WINDOW_MS)]));
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return [...hash].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

/** Creates the document. Returns null, or the document that already existed (the same call came twice). */
export async function createOnce(db: Firestore, w: Write): Promise<Doc | null> {
  try {
    await db.commit([{ ...w, mustNotExist: true }]);
    return null;
  } catch (err) {
    // Whether Firestore reports "exists" or the rules refuse an overwrite, check
    const existing = err instanceof FirestoreError ? await db.get(w.path).catch(() => null) : null;
    if (existing) return existing;
    throw err;
  }
}

/** "14:02 UTC" */
export const timeOf = (v: string | number) => new Date(v).toISOString().slice(11, 16) + ' UTC';

/**
 * After adding an expense or payment: bump the group's activity counter, as
 * the app does, so other members see an unread badge (src/lib/activity.ts).
 * Best effort: what was added is already saved, so a failure is ignored.
 */
export async function bumpActivity(db: Firestore, groupId: string, uid: string, kind: 'expense' | 'payment') {
  try {
    await db.commit([{
      path: `groups/${groupId}`,
      data: { activity: { by: uid, kind } },
      updateFields: ['activity.by', 'activity.kind'],
      serverTime: ['activity.at'],
      increment: { 'activity.n': 1 },
    }]);
  } catch (err) {
    console.warn('[splitr-mcp] could not update group activity', err);
  }
}
