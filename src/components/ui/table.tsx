import * as React from 'react';
import { cn } from '@/lib/utils';

/** Table: 52px rows, light dividers, sticky header, hover row. Put it inside a scroll box for a sticky header. */
export function Table({ className, stack, ...props }: React.TableHTMLAttributes<HTMLTableElement> & { /** Cards instead of columns on a phone; see .stack-table in globals.css. */ stack?: boolean }) {
  return <table className={cn('w-full border-collapse text-sm', stack && 'stack-table', className)} {...props} />;
}
export function Th({ className, ...props }: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return <th className={cn('sticky top-0 h-10 border-b border-line bg-paper px-3 text-left text-xs font-semibold text-ink-2', className)} {...props} />;
}
export function Tr({ className, ...props }: React.HTMLAttributes<HTMLTableRowElement>) {
  return <tr className={cn('h-[52px] border-b border-line last:border-b-0 hover:bg-surface', className)} {...props} />;
}
export function Td({ className, ...props }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn('px-3 align-middle', className)} {...props} />;
}
