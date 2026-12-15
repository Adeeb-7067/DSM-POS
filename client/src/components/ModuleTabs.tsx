import { NavLink } from 'react-router-dom';
import { useAuth } from '../app/AuthContext';
import { tabsFor, type TabSet } from '../lib/deskNav';

/** Farm-X module strip: bordered track + orange active pill. */
export function ModuleTabs({ set }: { set: TabSet }) {
  const { user } = useAuth();
  const items = tabsFor(user, set);
  if (items.length === 0) return null;
  return (
    <nav
      aria-label="Module views"
      className="no-scrollbar flex max-w-full gap-1 overflow-x-auto rounded-2xl border border-line bg-white p-1.5 shadow-sm"
    >
      {items.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          className={({ isActive }) =>
            `whitespace-nowrap rounded-xl px-3.5 py-2 text-[13px] font-semibold transition ${
              isActive ? 'bg-orange text-white shadow-[0_6px_14px_rgba(249,115,22,0.28)]' : 'text-mute hover:bg-slate-50 hover:text-ink'
            }`
          }
        >
          {item.label}
        </NavLink>
      ))}
    </nav>
  );
}
