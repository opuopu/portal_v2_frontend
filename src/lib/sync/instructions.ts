import { reasonLabel, type SyncIssue } from './types';

// Plain instructions for fixing the KAM sheet, one per row that did not import. A Head sends these to
// the sales person who owns the row; nothing here writes to the sheet.

type Row = Pick<SyncIssue, 'sheetRow' | 'orderNumber' | 'reason' | 'detail'> & Partial<Pick<SyncIssue, 'owner'>>;

/** "Sam Seller (E100)", or just the ID when the portal does not know the person. */
export const ownerLabel = (o: SyncIssue['owner']): string => (o ? (o.fullName ? `${o.fullName} (${o.employeeId})` : o.employeeId) : '');

const where = (i: Row) => `Row ${i.sheetRow}${i.orderNumber ? `, order ${i.orderNumber}` : ''}`;

/** What to change, in one or two sentences a sales person can follow. */
export const instructionFor = (i: Row): string => {
  const detail = (i.detail ?? '').trim();
  const at = where(i);
  switch (i.reason) {
    case 'DUPLICATE_ORDER_NUMBER':
      return `${at}: this order number is already used on an earlier row. Keep one row for the order and delete or correct the repeat.`;
    case 'UNKNOWN_TEAM': {
      if (detail.includes('no service line')) return `${at}: the team in Delivered By exists but sits under no service line. No sheet change is needed; a Head must put the team under its service line.`;
      if (detail.includes('more than one team')) return `${at}: two teams share the name in Delivered By. No sheet change is needed; a Head must map this text to the right team.`;
      return `${at}: Delivered By "${detail}" matches no team. Write it as "Team Name | Person" using the team's exact name from the portal, or ask a Head to map the text.`;
    }
    case 'UNKNOWN_EMPLOYEE':
      return `${at}: employee ID "${detail}" is not in the portal. Correct the ID in the E.ID column, or ask for the person to be invited first.`;
    case 'MISSING_REQUIRED_VALUE':
      return `${at}: fill in the empty cell${detail.includes(',') ? 's' : ''}: ${detail || 'a required column'}.`;
    case 'MISSING_INSTRUCTION_SHEET':
      return `${at}: the Instruction Sheet link is empty. Paste the link to the instruction sheet in that cell. The order is already imported.`;
    case 'BAD_AMOUNT':
      return `${at}: ${detail || 'the Delivered Amount has a problem'}. Write the amount like $1,250.50 in the Delivered Amount cell. The order is already imported without an amount.`;
    case 'BAD_VALUE': {
      if (detail.startsWith('Order status')) return `${at}: ${detail} is not a status the portal knows. Use one of NRA, WIP, Delivered, Revision, Issues or Cancelled.`;
      return `${at}: a value cannot be read${detail ? ` (${detail})` : ''}. Write dates like 26-Nov-2026, amounts like $1,250.50, and deadlines like 26 November 2026 at 06:30:00 PM.`;
    }
    default:
      return `${at}: ${reasonLabel(i.reason)}${detail ? ` (${detail})` : ''}.`;
  }
};

/** Every open row as one message, ready to paste to the people who maintain the sheet. */
export const allInstructions = (issues: Row[]): string =>
  issues.length === 0 ? '' : ['Please fix these rows in the KAM sheet:', ...issues.map((i, n) => `${n + 1}. ${instructionFor(i)}${i.owner ? ` Owner: ${ownerLabel(i.owner)}.` : ''}`)].join('\n');
