import { useState, type ReactNode } from "react";
import { Bell, Home, LogOut, Menu, ShieldCheck, Sun, Moon } from "lucide-react";
import { useCampusTheme } from "./useCampusTheme";
import { Brand } from "../components/Brand";
import { useAuth } from "../modules/auth/AuthProvider";
import type { AuthSession } from "../modules/auth/types";
import { campusModules, type CampusModuleId } from "../modules/registry";
import { portalPath } from "../routing/portals";
import { moduleLabel, modulesForRole, navigate } from "../routing/routes";

type DashboardLayoutProps = {
  children: ReactNode;
  session: AuthSession;
  activeModule?: CampusModuleId;
  localLinks?: readonly CampusModuleId[];
};
export function DashboardLayout({
  children,
  session,
  activeModule = "dashboard",
  localLinks,
}: DashboardLayoutProps) {
  const { theme, toggleTheme } = useCampusTheme();
  const { signOut } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [noticeOpen, setNoticeOpen] = useState(false);
  const local = session.mode === "local" || session.mode === "campus-staging";
  const onlineDemo = session.mode === "demo-online";
  const links = localLinks ?? modulesForRole(session.role, onlineDemo);
  const [logoutError,setLogoutError] = useState("");
  const logout = async () => {
    try {
      if (local) { await signOut(); window.location.assign("/login"); }
      else { signOut(); navigate("/login"); }
    }
    catch (error) { setLogoutError(error instanceof Error ? error.message : "Uscita non riuscita."); }
  };
  const navLinks = () =>
    links.map((id) => {
      const Icon = campusModules[id].icon;
      return (
        <a
          key={id}
          className={`dash-nav-item${id === activeModule ? " active" : ""}`}
          href={portalPath(session.role, id)}
          onClick={() => setMenuOpen(false)}
          aria-current={id === activeModule ? "page" : undefined}
        >
          <Icon size={17} /> {moduleLabel(session.role, id)}
        </a>
      );
    });
  return (
    <main
      className={`dashboard-shell campus-app ${theme}`}
      data-theme={theme}
      data-portal="azienda"
    >
      <aside className="dash-sidebar">
        <a href="/" aria-label="Home JANUS">
          <Brand />
        </a>
        <div className="demo-pill">
          <span /> {onlineDemo ? "DEMO ONLINE" : local ? "BACKEND LOCALE" : "DEMO LOCALE"}
        </div>
        <div className="dash-nav-label">PORTALE AZIENDALE</div>
        <nav
          data-portal-navigation
          className="dash-nav"
          aria-label="Navigazione campus"
        >
          {navLinks()}
        </nav>
        <div className="sidebar-bottom">
          <ShieldCheck size={17} />
          <div>
            <b>{session.role}</b>
            <span>{local ? "Account sintetico · sessione server" : "Account demo · sessione locale"}</span>
          </div>
        </div>
      </aside>
      <section className="dash-main">
        <header className="dash-topbar">
          <button
            className="mobile-menu"
            aria-label={menuOpen ? "Chiudi menu" : "Apri menu"}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(!menuOpen)}
          >
            <Menu size={19} />
          </button>
          <a className="campus-home-link" href="/">
            <Home size={16} />
            <span>Home JANUS</span>
          </a>
          <div className="top-spacer" />
          <button
            className="icon-button"
            aria-label="Cambia tema"
            onClick={toggleTheme}
          >
            {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          <div className="account-context">
            <b>{session.role}</b>
            <span>{session.user.email}</span>
          </div>
          {!local && <button
            className="icon-button"
            aria-label="Notifiche"
            aria-expanded={noticeOpen}
            onClick={() => setNoticeOpen(!noticeOpen)}
          >
            <Bell size={18} />
          </button>}
          <button className="campus-logout" aria-label={onlineDemo ? "Cambia ruolo" : "Esci"} onClick={logout}>
            <LogOut size={16} />
            <span>{onlineDemo ? "Cambia ruolo" : "Esci"}</span>
          </button>
        </header>
        {logoutError && <div role="alert" className="campus-notice">{logoutError}</div>}
        {noticeOpen && (
          <div className="campus-notice" role="status">
            Nessuna nuova notifica nella demo locale.
          </div>
        )}
        {menuOpen && (
          <nav
            className="mobile-dash-menu"
            aria-label="Navigazione campus mobile"
          >
            {navLinks()}
          </nav>
        )}
        <div className="dashboard-content">
          {children}
          <footer className="dash-footer">
            <span>JANUS · Ambiente dimostrativo</span>
            <span>Solo dati sintetici · {local ? "Accesso persistente" : "Accesso demo"} {session.role}</span>
          </footer>
        </div>
      </section>
    </main>
  );
}
