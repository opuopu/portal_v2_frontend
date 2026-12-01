import * as React from 'react';
import { cn } from '@/lib/utils';

/** Table: 44px rows, light dividers, sticky header, hover row. Put it inside a scroll box for a sticky header. */
export function Table({ className, ...props }: React.TableHTMLAttributes<HTMLTableElement>) {
  return <table className={cn('w-full border-collapse text-sm', className)} {...props} />;
}
export function Th({ className, ...props }: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return <th className={cn('sticky top-0 h-10 border-b border-line bg-paper px-3 text-left text-xs font-medium text-ink-2', className)} {...props} />;
}
export function Tr({ className, ...props }: React.HTMLAttributes<HTMLTableRowElement>) {
  return <tr className={cn('h-11 border-b border-line last:border-b-0 hover:bg-surface', className)} {...props} />;
}
export function Td({ className, ...props }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn('px-3 align-middle', className)} {...props} />;
}
