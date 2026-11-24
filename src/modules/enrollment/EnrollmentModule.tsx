import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, ChevronDown, ClipboardList, GitMerge, Plus, Save } from "lucide-react";
import { Button } from "../../components/ui/button";
import type { Role } from "../../types/roles";
import { navigate } from "../../routing/routes";
import { EnrollmentSections } from "./EnrollmentSections";
import { newApplication, readApplications, resetApplications, writeApplications } from "./enrollmentDemoStore";
import { offers, orientationRequests, people } from "./enrollmentFixtures";
import { activationLabel, currentDraft, demoValidation, getChecklists, isEditable, sections, statusLabels, canReadEnrollmentDemo, enrollmentDemoPermissions, transitionEnrollmentDemo, type EnrollmentDemoRole, type Application, type Command, type Draft, type Section } from "./enrollmentModel";

import type { ValidationOptions } from "./enrollmentValidation";

const indexPath = "/campus/iscrizioni";
const detailPath = (id: string) => indexPath + "/" + id;
type Feedback = { text: string; error?: boolean };

function personLabel(application: Application) {
  return people[application.draft.person as keyof typeof people] ?? "Nuova pratica";
}

function Status({ application }: { application: Application }) {
  return <span className="en-status" data-status={application.status}>{statusLabels[application.status]}</span>;
}

function ApplicationIndex({ applications, create, reset, canEdit }: {
  applications: Application[]; create: (source?: string) => void; reset: () => void; canEdit: boolean;
}) {
  const [converting, setConverting] = useState(false);
  return <>
    <div className="en-toolbar">
      <div><h2>Pratiche di iscrizione</h2><p>{applications.length} pratiche dimostrative</p></div>
      {canEdit && <div className="en-actions">
        <Button type="button" variant="secondary" onClick={() => setConverting(!converting)} aria-expanded={converting}><GitMerge size={18} aria-hidden="true" />Converti da Orientamento</Button>
        <Button type="button" onClick={() => create()}><Plus size={18} aria-hidden="true" />Nuova pratica</Button>
      </div>}
    </div>
    {canEdit && converting && <section className="en-panel en-conversion" aria-label="Richieste di Orientamento demo">
      <h3>Richieste di Orientamento demo</h3>
      <ul>{orientationRequests.map((request) => {
        const existing = applications.find((item) => item.origin === request.id);
        return <li key={request.id}>
          <div><strong>{request.title}</strong><small>{request.id} · {existing ? "Già convertita" : request.suitable ? "Convertibile" : "Non idonea alla conversione"}</small></div>
          {existing ? <a className="en-link" href={detailPath(existing.id)}>Apri pratica</a>
            : <Button type="button" variant="secondary" size="small" disabled={!request.suitable} onClick={() => create(request.id)} aria-label={"Converti " + request.id}>Converti</Button>}
        </li>;
      })}</ul>
    </section>}
    <div className="en-applications">{applications.map((application) => {
      const offer = offers[application.draft.requested as keyof typeof offers];
      return <article className="en-panel en-application" key={application.id}>
        <div className="en-app-title">
          <span className="en-symbol"><ClipboardList size={20} aria-hidden="true" /></span>
          <div><a href={detailPath(application.id)}>{personLabel(application)}</a><small>{application.id.toUpperCase()} · {application.origin || "Manuale"}</small></div>
        </div>
        <div className="en-app-offer">{offer ?? "Offerta da selezionare"}</div>
        <div className="en-badges">
          <Status application={application} />
          {application.status === "approvata" && <span className="en-status en-activation-status">{activationLabel(application, { ...demoValidation, applications })}</span>}
        </div>
      </article>;
    })}</div>
    {canEdit && <div className="en-reset"><Button type="button" variant="secondary" size="small" onClick={reset}>Ripristina i dati demo</Button></div>}
  </>;
}

function SectionProgress({ completed }: { completed: number }) {
  return <div className="en-progress"><span>{completed} di 7 sezioni di compilazione complete</span>
    <progress value={completed} max={7} aria-label="Completezza della compilazione" /></div>;
}

function ApplicationDetail({ application, draft, setDraft, save, run, feedback, validation, permissions }: {
  application: Application; draft: Draft; setDraft: (draft: Draft) => void;
  save: () => void; run: (command: Command) => void; feedback?: Feedback; validation: ValidationOptions; permissions: ReturnType<typeof enrollmentDemoPermissions>;
}) {
  const [section, setSection] = useState<Section>(sections[0]);
  const [expanded, setExpanded] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusHeading = useRef(false);
  const sectionIndex = sections.indexOf(section);
  const checks = getChecklists(application, draft, validation);
  const dirty = JSON.stringify(draft) !== JSON.stringify(currentDraft(application));
  const editable = permissions.edit && isEditable(application.status);
  const indicators = [
    Boolean(draft.person && draft.identity), Boolean(draft.address && (draft.contact || draft.person === "minore")),
    draft.person === "adulto" || draft.person === "duplicato" || Object.values(draft.references).some((value) => value === "raggiungibile" || value === "tutore"),
    Boolean(draft.career.length && draft.careerSource), Boolean(draft.requested && draft.proposed),
    draft.document === "ricevuto", Boolean(draft.notice && draft.declaration && draft.signer),
    checks.presentation.every((check) => check.passed), application.status === "approvata", Boolean(application.activation.reference),
  ];
  const openSection = (next: Section) => {
    setExpanded(false);
    if (next === section) {
      heading.current?.focus();
      return;
    }
    focusHeading.current = true;
    setSection(next);
  };
  useEffect(() => {
    if (focusHeading.current) {
      heading.current?.focus();
      focusHeading.current = false;
    }
  }, [section]);

  return <>
    <a className="en-link en-back" href={indexPath}><ArrowLeft size={17} aria-hidden="true" />Tutte le pratiche</a>
    <div className="en-toolbar">
      <div><p className="en-id">{application.id.toUpperCase()} {application.origin && " · Origine " + application.origin}</p><h2>{personLabel({ ...application, draft })}</h2></div>
      <div className="en-actions">
        <Status application={application} />
        {application.status === "approvata" && <span className="en-status en-activation-status">{activationLabel(application, validation)}</span>}
        {editable && <Button type="button" variant="secondary" onClick={save}><Save size={17} aria-hidden="true" />Salva bozza</Button>}
      </div>
    </div>
    <SectionProgress completed={indicators.slice(0, 7).filter(Boolean).length} />
    {dirty && <p className="en-unsaved">Modifiche da salvare</p>}
    {feedback && !feedback.error && <p className="en-feedback" role="status">{feedback.text}</p>}
    <div className="en-workspace">
      <nav className="en-panel en-section-nav" aria-label="Sezioni della pratica" data-expanded={expanded}>
        <button className="en-mobile-toggle" type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {sectionIndex + 1}/10 · {section}<ChevronDown size={16} aria-hidden="true" />
        </button>
        <ol>{sections.map((item, index) => <li key={item}>
          <button type="button" aria-current={item === section ? "step" : undefined} onClick={() => openSection(item)}>
            <span className="en-step-icon">{indicators[index] ? <Check size={14} aria-label="Completa" /> : index + 1}</span>{item}
          </button>
        </li>)}</ol>
      </nav>
      <section className="en-panel en-form" aria-labelledby="en-section-title">
        <p className="en-section-count">Sezione {sectionIndex + 1} di 10</p>
        <h3 ref={heading} tabIndex={-1} id="en-section-title">{section}</h3>
        {feedback?.error && <p className="en-feedback en-error" role="alert">{feedback.text}</p>}
        <EnrollmentSections key={section} section={section} application={application} draft={draft} editable={editable} setDraft={setDraft} run={run} openSection={openSection} checks={checks} validation={validation} permissions={permissions} />
        <div className="en-steps">
          <Button type="button" variant="secondary" size="small" disabled={sectionIndex === 0} onClick={() => openSection(sections[sectionIndex - 1])}><ArrowLeft size={16} aria-hidden="true" />Indietro</Button>
          <Button type="button" variant="secondary" size="small" disabled={sectionIndex === sections.length - 1} onClick={() => openSection(sections[sectionIndex + 1])}>Avanti<ArrowRight size={16} aria-hidden="true" /></Button>
        </div>
      </section>
    </div>
  </>;
}

export function EnrollmentModule({ role, applicationId }: { role: Role; applicationId?: string }) {
  if (!canReadEnrollmentDemo(role)) return null;
  return <EnrollmentDemo key={role} role={role} applicationId={applicationId} />;
}

function EnrollmentDemo({ role, applicationId }: { role: EnrollmentDemoRole; applicationId?: string }) {
  const permissions = enrollmentDemoPermissions(role);
  const [applications, setApplications] = useState(readApplications);
  const latestApplications = useRef(applications);
  const [edits, setEdits] = useState<Record<string, Draft>>({});
  const [feedback, setFeedback] = useState<Feedback>();
  const application = applications.find((item) => item.id === applicationId);
  const validation = { ...demoValidation, applications, expectedRevision: application?.revisions.at(-1)?.number,
    expectedDraftVersion: application?.draftVersion };
  const draft = application ? edits[application.id] ?? currentDraft(application) : undefined;
  const dirty = application && draft && JSON.stringify(draft) !== JSON.stringify(currentDraft(application));

  useEffect(() => { setFeedback(undefined); }, [applicationId]);
  useEffect(() => {
    if (!dirty || !applicationId) return;
    const beforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    const onClick = (event: MouseEvent) => {
      const anchor = event.target instanceof window.Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!anchor || anchor.pathname === window.location.pathname || anchor.target === "_blank" || event.button !== 0 ||
          event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (!window.confirm("Uscire dalla pratica e scartare le modifiche non salvate?")) {
        event.preventDefault();
        return;
      }
      setEdits((previous) => {
        const next = { ...previous };
        delete next[applicationId];
        return next;
      });
    };
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [applicationId, dirty]);

  const persist = (next: Application[]) => {
    try {
      writeApplications(next);
      latestApplications.current = next;
      setApplications(next);
      return true;
    } catch {
      setFeedback({ text: "Salvataggio non riuscito. Verifica che il browser consenta l’archiviazione nella scheda e riprova.", error: true });
      return false;
    }
  };
  const create = (source?: string) => {
    if (!permissions.edit) return;
    const current = latestApplications.current;
    const item = newApplication(current, source);
    if (!item) {
      setFeedback({ text: "La richiesta selezionata non è convertibile.", error: true });
      return;
    }
    if (current.includes(item) || persist([...current, item])) navigate(detailPath(item.id));
  };
  const save = (updated: Application, message: string) => {
    if (!persist(latestApplications.current.map((item) => item.id === updated.id ? updated : item))) return;
    setEdits((previous) => {
      const next = { ...previous };
      delete next[updated.id];
      return next;
    });
    setFeedback({ text: message });
  };
  const reset = () => {
    if (!permissions.edit) return;
    if (!window.confirm("Ripristinare le pratiche iniziali e rimuovere le modifiche demo in questa scheda?")) return;
    try {
      const resetData = resetApplications();
      latestApplications.current = resetData;
      setApplications(resetData);
      setEdits({});
      setFeedback({ text: "Dati demo ripristinati." });
    } catch {
      setFeedback({ text: "Ripristino non riuscito. Verifica le impostazioni del browser.", error: true });
    }
  };

  return <div className="enrollment">
    <p className="en-demo"><strong>Simulazione interna</strong><span>Pratiche e allegati sintetici, salvataggio in questa scheda.</span>
      {permissions.decide && <span>Admin demo · Consultazione e decisioni.</span>}</p>
    {!applicationId ? <>
      {feedback && <p className={feedback.error ? "en-feedback en-error" : "en-feedback"} role={feedback.error ? "alert" : "status"}>{feedback.text}</p>}
      <ApplicationIndex applications={applications} create={create} reset={reset} canEdit={permissions.edit} />
    </> : application && draft
      ? <ApplicationDetail key={application.id} application={application} draft={draft} feedback={feedback} validation={validation} permissions={permissions}
          setDraft={(next) => {
            if (!permissions.edit || !isEditable(application.status)) return;
            setEdits((previous) => ({ ...previous, [application.id]: next }));
            setFeedback(undefined);
          }}
          save={() => {
            if (permissions.edit && isEditable(application.status))
              save({ ...application, draft, draftVersion: (application.draftVersion ?? 0) + 1 }, "Bozza salvata in questa scheda.");
          }}
          run={(command) => {
            const current = latestApplications.current;
            const latest = current.find(item => item.id === application.id);
            if (!latest) return;
            const result = transitionEnrollmentDemo(role, latest, command, { ...validation, applications: current });
            if (result.application === latest) return;
            if (result.application) save(result.application, "Pratica demo aggiornata.");
            else setFeedback({ text: result.error, error: true });
          }} />
      : <div className="en-panel en-form"><h2>Pratica demo non disponibile</h2><p>Puoi aprire una pratica presente in questa scheda.</p><a className="en-link" href={indexPath}>Tutte le pratiche</a></div>}
  </div>;
}
