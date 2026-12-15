import type { ReactNode } from 'react';

export function DataTable({
  columns,
  children,
  empty,
  toolbar,
  dense,
}: {
  columns: Array<string | { label: string; align?: 'left' | 'right' | 'center'; className?: string }>;
  children: ReactNode;
  empty?: ReactNode;
  toolbar?: ReactNode;
  dense?: boolean;
}) {
  const pad = dense ? 'px-3 py-2' : 'px-4 py-3';
  return (
    <div className="surface overflow-hidden">
      {toolbar ? <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-[#f8fafc]/60 px-4 py-3">{toolbar}</div> : null}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead>
            <tr>
              {columns.map((column) => {
                const label = typeof column === 'string' ? column : column.label;
                const align = typeof column === 'string' ? 'left' : column.align ?? 'left';
                const extra = typeof column === 'string' ? '' : column.className ?? '';
                return (
                  <th
                    key={label}
                    className={`${pad} ${align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left'} ${extra}`}
                  >
                    {label}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>{children}</tbody>
        </table>
      </div>
      {empty}
    </div>
  );
}

export function Td({
  children,
  align = 'left',
  mono,
  className = '',
  dense,
}: {
  children: ReactNode;
  align?: 'left' | 'right' | 'center';
  mono?: boolean;
  className?: string;
  dense?: boolean;
}) {
  const pad = dense ? 'px-3 py-2.5' : 'px-4 py-3';
  return (
    <td
      className={`${pad} ${align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : ''} ${
        mono ? 'font-mono text-xs' : ''
      } ${className}`}
    >
      {children}
    </td>
  );
}
