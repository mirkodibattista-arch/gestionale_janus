import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { createDemoAuthService, DEMO_SESSION_KEY } from "./demoAuthService";
import { demoRoleSession, type DemoRole } from "../demo-online/roles";
import { demoRoleKey, resetDemoOnline } from "../demo-online/storage";
import type { AuthSession } from "./types";
import { realClient } from "./realAuth";
import { useRealAuth } from "./useRealAuth";
import { cloudMode, persistentMode, LocalApiError, persistentAdapter as api, type LocalProfile, type MfaChallenge } from "../campus-local/api";

const demoEnabled = (import.meta.env.VITE_AUTH_MODE ?? "demo") === "demo";
const service = demoEnabled ? createDemoAuthService({
  getItem: (key) => window.localStorage.getItem(key),
  setItem: (key, value) => window.localStorage.setItem(key, value),
  removeItem: (key) => window.localStorage.removeItem(key),
}) : null;
type AuthContextValue = {
  session: AuthSession | null;
  demoEnabled: boolean;
  realEnabled: boolean;
  token: string | null;
  loading: boolean;
  notice: string;
  signIn: (email: string, password: string) => Promise<AuthSession | MfaChallenge>;
  enterDemo?: (role: DemoRole) => AuthSession;
  resetDemo?: () => Promise<void>;
  verifyMfa?: (factorId: string, code: string) => Promise<AuthSession>;
  signOut: () => void | Promise<void>;
};
const AuthContext = createContext<AuthContextValue | null>(null);

function DemoAuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthSession | null>(() =>
    service?.getSession() ?? null,
  );
  useEffect(() => {
    const refresh = () => setSession(service?.getSession() ?? null);
    const onStorage = (event: StorageEvent) => {
      if (event.key === DEMO_SESSION_KEY || event.key === null) refresh();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", refresh);
    const timer = session
      ? window.setTimeout(refresh, Math.max(0, session.expiresAt - Date.now()))
      : undefined;
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", refresh);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [session?.expiresAt]);

  const signIn = async (email: string, password: string) => {
    if (!service)
      throw new Error(
        "Accesso non configurato. La modalità demo è disattivata.",
      );
    const authenticated = await service.signIn(email, password);
    setSession(authenticated);
    return authenticated;
  };
  const signOut = () => {
    service?.signOut();
    setSession(null);
  };
  return (
    <AuthContext.Provider value={{ session, demoEnabled, realEnabled: false, token: null, loading: false, notice: "", signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

function OnlineDemoAuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthSession | null>(() => {
    try { return demoRoleSession(sessionStorage.getItem(demoRoleKey)); }
    catch { return null; }
  });
  const enterDemo = (role: DemoRole) => {
    const next = demoRoleSession(role);
    if (!next) throw new Error("Ruolo demo non disponibile.");
    try { sessionStorage.setItem(demoRoleKey, role); } catch { /* The role still works for this page. */ }
    setSession(next);
    return next;
  };
  const signOut = () => {
    try { sessionStorage.removeItem(demoRoleKey); } catch { /* The in-memory selection is cleared below. */ }
    setSession(null);
  };
  const resetDemo = async () => {
    await resetDemoOnline();
    setSession(null);
    window.location.replace("/login");
  };
  return <AuthContext.Provider value={{
    session, enterDemo, resetDemo, signOut, demoEnabled: false, realEnabled: false,
    token: null, loading: false, notice: "",
    signIn: async () => { throw new Error("Seleziona un ruolo per aprire la demo."); },
  }}>{children}</AuthContext.Provider>;
}

function RealAuthProvider({ children, client }: {
  children: ReactNode;
  client: NonNullable<typeof realClient>;
}) {
  const auth = useRealAuth(client);
  return (
    <AuthContext.Provider value={{ ...auth, demoEnabled: false, realEnabled: true }}>
      {children}
    </AuthContext.Provider>
  );
}

function localSession(profile: LocalProfile): AuthSession {
  return { user:{id:profile.id,email:profile.email,displayName:profile.ruolo},role:profile.ruolo,mode:cloudMode ? "campus-staging" : "local",expiresAt:profile.scade };
}
function LocalAuthProvider({children}:{children:ReactNode}) {
  const [session,setSession] = useState<AuthSession|null>(null);
  const [loading,setLoading] = useState(true);
  const [notice,setNotice] = useState("");
  useEffect(()=>{
    let live=true;
    api.call("campus-locale","profilo",{}).then(profile=>{if(live)setSession(localSession(profile));})
      .catch(error=>{if(live && (!(error instanceof LocalApiError) || error.status!==401)) setNotice(error.message);})
      .finally(()=>{if(live)setLoading(false);});
    return ()=>{live=false;};
  },[]);
  useEffect(()=>{
    if(!session)return;
    const expire=()=>{setSession(null);setNotice("Sessione scaduta. Accedi di nuovo.");};
    window.addEventListener("janus-local-expired",expire);
    const timer=window.setTimeout(expire,Math.max(session.expiresAt-Date.now(),0));
    return ()=>{window.removeEventListener("janus-local-expired",expire);window.clearTimeout(timer);};
  },[session]);
  const signIn=async(email:string,password:string)=>{
    const profile = await api.call("campus-locale","accedi",{email,password});
    if ("mfa" in profile) return profile;
    const result = localSession(profile);
    setSession(result);setNotice("");return result;
  };
  const verifyMfa = async (factorId: string, code: string) => {
    const result = localSession(await api.call("campus-locale", "verificamfa", { factorId, code }));
    setSession(result);
    setNotice("");
    return result;
  };
  const signOut=async()=>{
    await api.call("campus-locale","esci",{});
    setSession(null);
  };
  return <AuthContext.Provider value={{ session,loading,notice,signIn,verifyMfa:cloudMode ? verifyMfa : undefined,signOut,token:null,demoEnabled:false,realEnabled:true }}>
    {children}
  </AuthContext.Provider>;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  if (import.meta.env.VITE_AUTH_MODE === "demo-online") return <OnlineDemoAuthProvider>{children}</OnlineDemoAuthProvider>;
  if (import.meta.env.VITE_AUTH_MODE === "campus-staging" || persistentMode) return <LocalAuthProvider>{children}</LocalAuthProvider>;
  return realClient
    ? <RealAuthProvider client={realClient}>{children}</RealAuthProvider>
    : <DemoAuthProvider>{children}</DemoAuthProvider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth richiede AuthProvider.");
  return context;
}
