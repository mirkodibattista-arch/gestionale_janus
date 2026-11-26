import { OrientationPage } from "./pages/OrientationPage";
import { useOrientationForm } from "./modules/orientation/hooks/useOrientationForm";
import { lazy, Suspense, useEffect } from "react";
import { demoOnline } from "./modules/demo-online/storage";
import { persistentMode } from "./modules/campus-local/api";
import { StudentPortalPage } from "./modules/student-portal/StudentPortalPage";
import { portalForRole, portalPath, sessionPath } from "./routing/portals";
import { canReadOrientation, orientationPath } from "../supabase/functions/_shared/janusOrientation";
import { OrientationInbox } from "./modules/orientation-inbox/OrientationInbox";
import { AuthProvider, useAuth } from "./modules/auth/AuthProvider";
import { CampusProvider } from "./modules/campus/CampusProvider";
import { CampusPage } from "./pages/CampusPage";
import { AccessDeniedPage } from "./pages/AccessDeniedPage";

import { LoginPage } from "./pages/LoginPage";

import { canAccessModule, isModuleId, navigate } from "./routing/routes";
import { useAppRoute } from "./routing/useAppRoute";

const LocalCampus=lazy(()=>import("./modules/campus-local/LocalCampus").then(module=>({default:module.LocalCampus})));

function PortalRedirect({ to }: { to: string }) {
  useEffect(() => {
    navigate(to, { replace: true });
  }, [to]);
  return null;
}
function AppRoutes() {
  const route = useAppRoute();
  const { session, token, loading, notice } = useAuth();
  const orientationForm = useOrientationForm();
  if (route.page === "home" || route.page === "orientation")
    return (
      <OrientationPage
        onDashboard={() => navigate("/login")}
        controller={(persistentMode || demoOnline) ? { ...orientationForm, submit: async event => {
          event.preventDefault();
          orientationForm.setError(demoOnline
            ? "Invio disattivato nella demo. Puoi convertire una richiesta sintetica dal modulo Iscrizioni."
            : "Invio pubblico sospeso nel collaudo isolato. Usa la coda sintetica in dashboard.");
        }} : orientationForm}
        formOnly={route.page === "orientation"}
      />
    );
  if (route.page === "not-found") return <AccessDeniedPage notFound />;
  if (loading) return <main className="auth-page"><p role="status">Verifica sessione…</p></main>;
  if (route.page === "login")
    return session && !demoOnline ? (
      <PortalRedirect to={sessionPath(session)} />
    ) : (
      <LoginPage notice={notice} />
    );
  if (!session)
    return (
      <LoginPage notice={notice || "Accedi per aprire il campus."} />
    );
  if (import.meta.env.VITE_AUTH_MODE !== "demo-online" && (session.mode === "local" || session.mode === "campus-staging")) {
    if (route.portal === "studente") return <AccessDeniedPage />;
    if (route.applicationId?.startsWith("demo-")) return <AccessDeniedPage notFound />;
    return <Suspense fallback={<p role="status">Caricamento campus…</p>}>
      <LocalCampus key={session.user.id} session={session} module={route.moduleId} applicationId={route.applicationId}/>
    </Suspense>;
  }
  if (import.meta.env.VITE_AUTH_MODE !== "demo-online" && session.mode === "supabase") {
    if (route.portal === "studente" || !canReadOrientation(session.role) || !token) {
      return <AccessDeniedPage />;
    }
    if (route.moduleId === "dashboard") return <PortalRedirect to={orientationPath} />;
    if (route.moduleId !== "richieste-orientamento") return <AccessDeniedPage />;
    if (!route.portal || window.location.hash.startsWith("#/")) {
      return <PortalRedirect to={orientationPath} />;
    }
    return <OrientationInbox key={session.user.id} token={token} />;
  }
  if (route.moduleId === "richieste-orientamento") return <AccessDeniedPage />;
  if (!isModuleId(route.moduleId)) return <AccessDeniedPage notFound />;
  if (!canAccessModule(session.role, route.moduleId, demoOnline))
    return <AccessDeniedPage />;
  if (route.portal && route.portal !== portalForRole(session.role))
    return <AccessDeniedPage />;
  if (!route.portal)
    return <PortalRedirect to={portalPath(session.role, route.moduleId)} />;
  if (window.location.hash.startsWith("#/"))
    return <PortalRedirect to={portalPath(session.role, route.moduleId)} />;
  if (session.role === "Studente")
    return (
      <StudentPortalPage
        key={session.user.id}
        session={session}
        moduleId={route.moduleId}
      />
    );
  return (
    <CampusPage
      key={session.user.id}
      moduleId={route.moduleId}
      applicationId={route.applicationId}
      session={session}
    />
  );
}
export default function App() {
  if (import.meta.env.VITE_AUTH_MODE === "campus-staging" || persistentMode) return <AuthProvider><AppRoutes /></AuthProvider>;
  return (
    <AuthProvider>
      <CampusProvider>
        <AppRoutes />
      </CampusProvider>
    </AuthProvider>
  );
}
