import { NavLink, Outlet } from "react-router-dom";
import { useIsViewer } from "../lib/role";
import { useReviewQueue } from "../pages/dashboard/useReviewQueue";
import { Icon, type IconName } from "./Icon";
import styles from "./Layout.module.css";
import { QuickAdd } from "./QuickAdd";
import { SignOut } from "./SignOut";
import { ThemeToggle } from "./ThemeToggle";

const LINKS: Array<{ to: string; label: string; icon: IconName; end: boolean }> = [
  { to: "/", label: "Dashboard", icon: "dashboard", end: true },
  { to: "/applications", label: "Applications", icon: "applications", end: false },
  { to: "/contacts", label: "Contacts", icon: "contacts", end: false },
  { to: "/followups", label: "Follow-ups", icon: "followups", end: false },
];
const SETTINGS = { to: "/settings", label: "Settings", icon: "settings" as IconName, end: false };

function NavItem({ to, label, icon, end, badge }: (typeof LINKS)[number] & { badge?: number }) {
  return (
    <NavLink to={to} end={end} className={({ isActive }) => (isActive ? `${styles.link} ${styles.active}` : styles.link)}>
      <Icon name={icon} size={18} />
      <span className={styles.label}>{label}</span>
      {badge ? (
        <>
          <span className={`${styles.badge} num`} aria-hidden="true">
            {badge}
          </span>
          <span className="sr-only">{`, ${badge} need review`}</span>
        </>
      ) : null}
    </NavLink>
  );
}

export function Layout() {
  const review = useReviewQueue();
  const viewer = useIsViewer();
  const links = viewer ? LINKS.filter((l) => l.to === "/" || l.to === "/applications") : LINKS;
  return (
    <div className={styles.shell}>
      <a className={styles.skip} href="#main">
        Skip to main content
      </a>
      <aside className={styles.sidebar}>
        <strong className={styles.brand}>
          <span className={styles.mark} aria-hidden="true">
            P
          </span>
          <span className={styles.label}>PrepPilot</span>
        </strong>
        <nav aria-label="Main" className={styles.nav}>
          <ul>
            {links.map((l) => (
              <li key={l.to}>
                <NavItem {...l} badge={l.to === "/" ? review.data?.total : undefined} />
              </li>
            ))}
          </ul>
          {!viewer && (
            <ul className={styles.bottom}>
              <li>
                <NavItem {...SETTINGS} />
              </li>
            </ul>
          )}
        </nav>
      </aside>
      <div className={styles.column}>
        <header className={styles.topbar}>
          {viewer ? <span className="muted">View only</span> : <QuickAdd />}
          <SignOut />
          <ThemeToggle />
        </header>
        <main id="main" tabIndex={-1} className={styles.main}>
          <Outlet />
        </main>
      </div>
    </div>
  );
}
