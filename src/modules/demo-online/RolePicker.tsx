import { useState } from "react";
import { ArrowRight, RotateCcw } from "lucide-react";
import { useAuth } from "../auth/AuthProvider";
import { sessionPath } from "../../routing/portals";
import { navigate } from "../../routing/routes";
import { demoRoles } from "./roles";

export function RolePicker() {
  const { enterDemo, resetDemo, session } = useAuth();
  const [error, setError] = useState("");
  const [resetting, setResetting] = useState(false);
  const reset = async () => {
    if (!resetDemo || !window.confirm("Azzerare le modifiche della demo in questo browser e ripristinare i dati iniziali?")) return;
    setResetting(true);
    setError("");
    try { await resetDemo(); }
    catch {
      setError("Ripristino non riuscito. Verifica le impostazioni di archiviazione del browser.");
      setResetting(false);
    }
  };
  return <>
    <div className="auth-role-grid" aria-label="Ruoli dimostrativi">
      {demoRoles.map(role => <button key={role} type="button" className="auth-role" disabled={resetting}
        onClick={() => { if (enterDemo) navigate(sessionPath(enterDemo(role))); }}>
        <span>{role}{role === session?.role && <small>Ruolo corrente</small>}</span><ArrowRight size={16} aria-hidden="true" />
      </button>)}
    </div>
    <p className="auth-disclaimer">Usa solo dati sintetici. Le modifiche salvate restano in questo browser.</p>
    <button type="button" className="recovery-link auth-reset" disabled={resetting} onClick={() => void reset()}>
      <RotateCcw size={15} aria-hidden="true" /> Azzera i dati demo
    </button>
    {error && <p className="auth-error" role="alert">{error}</p>}
  </>;
}
