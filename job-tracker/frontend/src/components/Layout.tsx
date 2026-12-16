import { NavLink, Outlet } from "react-router-dom";
import styles from "./Layout.module.css";
import { QuickAdd } from "./QuickAdd";
import { ThemeToggle } from "./ThemeToggle";

const LINKS = [
  { to: "/", label: "Dashboard", end: true },
  { to: "/applications", label: "Applications", end: false },
  { to: "/settings", label: "Settings", end: false },
];

export function Layout() {
  return (
    <>
      <a className={styles.skip} href="#main">
        Skip to main content
      </a>
      <header className={styles.header}>
        <strong className={styles.brand}>PrepPilot</strong>
        <nav aria-label="Main">
          <ul className={styles.nav}>
            {LINKS.map((l) => (
              <li key={l.to}>
                <NavLink to={l.to} end={l.end} className={({ isActive }) => (isActive ? styles.active : styles.link)}>
                  {l.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <QuickAdd />
        <ThemeToggle />
      </header>
      <main id="main" tabIndex={-1} className={styles.main}>
        <Outlet />
      </main>
    </>
  );
}
