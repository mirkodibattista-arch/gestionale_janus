import { demoOnline } from "../demo-online/storage";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, ChevronDown, ClipboardList, GitMerge, Plus, Save } from "lucide-react";
import { Button } from "../../components/ui/button";
import type { Role } from "../../types/roles";
import { navigate } from "../../routing/routes";
import { EnrollmentSections } from "./EnrollmentSections";
import { enrollmentStorageKey, newApplication, readEnrollment, updateEnrollment } from "./enrollmentDemoStore";
import { offers, orientationRequests, people } from "./enrollmentFixtures";
import { activationLabel, currentDraft, compilationIndicators, demoValidation, getChecklists, isEditable, sections, statusLabels, canReadEnrollmentDemo, enrollmentWorkflowPermissions, transitionEnrollmentDemo, type EnrollmentDemoRole, type Application, type Command, type Draft, type Section } from "./enrollmentModel";

import { validationStamp, type ValidationOptions } from "./enrollmentValidation";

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
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [year, setYear] = useState("");
  const [offerFilter, setOfferFilter] = useState("");
  const [origin, setOrigin] = useState("");
  const [order, setOrder] = useState("");
  const collator = new Intl.Collator("it", { numeric: true, sensitivity: "base" });
  const normalized = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  const query = normalized(search.trim());
  const validation = { ...demoValidation, applications };
  const years = new Set(demoValidation.catalog.profiles.flatMap(profile => profile.annuality ? [profile.annuality] : []));
  const filtered = applications.map((application) => {
    const draft = currentDraft(application);
    const stamp = isEditable(application.status)
      ? validationStamp(application, draft, validation)
      : application.revisions.at(-1)?.validation;
    const profile = demoValidation.catalog.profiles.find(item => item.id === stamp?.profileId && item.version === stamp.profileVersion);
    return { application, draft, annuality: profile?.annuality ?? "unspecified" };
  }).filter(({ application, draft, annuality }) =>
    (!query || normalized(personLabel(application)).includes(query) || normalized(application.id).includes(query)) &&
    (!status || application.status === status) && (!year || annuality === year) &&
    (!offerFilter || (draft.requested || "unspecified") === offerFilter) &&
    (!origin || (application.origin ? "orientation" : "manual") === origin));
  if (order) filtered.sort(({ application: first }, { application: second }) => {
    if (order === "status") return collator.compare(statusLabels[first.status], statusLabels[second.status]) || collator.compare(first.id, second.id);
    if (order === "name") return collator.compare(personLabel(first), personLabel(second)) || collator.compare(first.id, second.id);
    return collator.compare(first.id, second.id);
  });
  const clearFilters = () => { setSearch(""); setStatus(""); setYear(""); setOfferFilter(""); setOrigin(""); setOrder(""); };
  return <>
    <div className="en-toolbar">
      <div><h2>Pratiche di iscrizione</h2></div>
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
    <div className="en-summary-panel en-panel">
      <dl className="en-summary" aria-label="Riepilogo delle pratiche">
        <div><dt>Totale pratiche</dt><dd>{applications.length}</dd></div>
        <div><dt>Bozze e integrazioni</dt><dd>{applications.filter(app => isEditable(app.status)).length}</dd></div>
        <div><dt>In verifica</dt><dd>{applications.filter(app => app.status === "in_verifica").length}</dd></div>
        <div><dt>Approvate</dt><dd>{applications.filter(app => app.status === "approvata").length}</dd></div>
        <div><dt>Respinte</dt><dd>{applications.filter(app => app.status === "respinta").length}</dd></div>
        <div><dt>Attivate</dt><dd>{applications.filter(app => Boolean(app.activation.reference)).length}</dd></div>
      </dl>
      <p>Le pratiche attivate sono conteggiate anche tra le approvate.</p>
    </div>
    <div className="en-filters en-panel">
      <label>Cerca per nominativo o codice<input type="search" value={search} onChange={event => setSearch(event.target.value)} /></label>
      <div className="en-filter-field"><label htmlFor="en-filter-status">Stato</label><select id="en-filter-status" value={status} onChange={event => setStatus(event.target.value)}>
        <option value="">Tutti</option>{Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></div>
      <div className="en-filter-field"><label htmlFor="en-filter-year">Annualità</label><select id="en-filter-year" value={year} onChange={event => setYear(event.target.value)}>
        <option value="">Tutte</option>{[...years].map(value => <option key={value}>{value}</option>)}<option value="unspecified">Da definire</option>
      </select></div>
      <div className="en-filter-field"><label htmlFor="en-filter-offer">Offerta formativa</label><select id="en-filter-offer" value={offerFilter} onChange={event => setOfferFilter(event.target.value)}>
        <option value="">Tutte</option>{Object.entries(offers).map(([value, label]) => <option key={value} value={value}>{label}</option>)}<option value="unspecified">Da selezionare</option>
      </select></div>
      <div className="en-filter-field"><label htmlFor="en-filter-origin">Origine</label><select id="en-filter-origin" value={origin} onChange={event => setOrigin(event.target.value)}>
        <option value="">Tutte</option><option value="manual">Manuale</option><option value="orientation">Orientamento</option>
      </select></div>
      <div className="en-filter-field"><label htmlFor="en-filter-order">Ordina per</label><select id="en-filter-order" value={order} onChange={event => setOrder(event.target.value)}>
        <option value="">Inserimento</option><option value="code">Codice pratica</option><option value="name">Nominativo</option><option value="status">Stato</option>
      </select></div>
      <div className="en-filter-result">
        <span role="status">{filtered.length} di {applications.length} pratiche</span>
        <Button type="button" variant="secondary" size="small" onClick={clearFilters}>Azzera filtri</Button>
      </div>
    </div>
    {filtered.length === 0 && <p className="en-empty en-panel">Nessuna pratica corrisponde ai filtri.</p>}
    <div className="en-applications">{filtered.map(({ application, draft, annuality }) => {
      const offer = offers[draft.requested as keyof typeof offers]?.replace(/^\d{4}\/\d{2} · /, "");
      const nextPhase = isEditable(application.status) ? "presentation"
        : application.status === "in_verifica" ? "approval"
        : application.status === "approvata" && !application.activation.reference ? "activation" : undefined;
      const missing = nextPhase && getChecklists(application, draft, validation)[nextPhase].filter(check => !check.passed);
      return <article className="en-panel en-application" key={application.id}>
        <div className="en-app-title">
          <span className="en-symbol"><ClipboardList size={20} aria-hidden="true" /></span>
          <div><a href={detailPath(application.id)}>{personLabel(application)}</a><small>{application.id.toUpperCase()} · {application.origin || "Manuale"}</small></div>
        </div>
        <div className="en-app-offer">{offer ?? "Offerta da selezionare"}<small>Annualità {annuality === "unspecified" ? "da definire" : annuality}</small></div>
        <div className="en-badges">
          <Status application={application} />
          {application.status === "approvata" && <span className="en-status en-activation-status">{activationLabel(application, validation)}</span>}
          <span className="en-compilation">Compilazione {compilationIndicators(draft).filter(Boolean).length}/7</span>
        </div>
        {missing && missing.length > 0 && <p className="en-requirements"><strong>{missing[0].id}</strong> · {missing[0].label}
          {missing.length > 1 && <small> · Altri requisiti da verificare: {missing.length - 1}</small>}</p>}
      </article>;
    })}</div>
    {canEdit && <div className="en-reset"><Button type="button" variant="secondary" size="small" onClick={reset}>{demoOnline ? "Ripristina le pratiche demo" : "Ripristina i dati demo"}</Button></div>}
  </>;
}

function SectionProgress({ completed }: { completed: number }) {
  return <div className="en-progress"><span>{completed} di 7 sezioni di compilazione complete</span>
    <progress value={completed} max={7} aria-label="Completezza della compilazione" /></div>;
}

function ApplicationDetail({ application, draft, setDraft, save, run, feedback, validation, permissions }: {
  application: Application; draft: Draft; setDraft: (draft: Draft) => void;
  save: () => void; run: (command: Command) => void; feedback?: Feedback; validation: ValidationOptions; permissions: ReturnType<typeof enrollmentWorkflowPermissions>;
}) {
  const [section, setSection] = useState<Section>(sections[0]);
  const [expanded, setExpanded] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusHeading = useRef(false);
  const sectionIndex = sections.indexOf(section);
  const checks = getChecklists(application, draft, validation);
  const dirty = JSON.stringify(draft) !== JSON.stringify(currentDraft(application));
  const editable = permissions.edit && isEditable(application.status);
  const compilation = compilationIndicators(draft);
  const indicators = [...compilation, checks.presentation.every((check) => check.passed),
    application.status === "approvata", Boolean(application.activation.reference)];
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
    <SectionProgress completed={compilation.filter(Boolean).length} />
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
        {!editable && <p className="en-readonly">Dati della domanda in sola lettura</p>}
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
  if (!canReadEnrollmentDemo(role, demoOnline)) return null;
  return <EnrollmentDemo key={role} role={role} applicationId={applicationId} />;
}

function EnrollmentDemo({ role, applicationId }: { role: EnrollmentDemoRole; applicationId?: string }) {
  const permissions = enrollmentWorkflowPermissions(role, demoOnline);
  const [snapshot, setSnapshot] = useState(readEnrollment);
  const { applications } = snapshot;
  const mounted = useRef(false);
  const [edits, setEdits] = useState<Record<string, { draft: Draft; version: number }>>({});
  const [feedback, setFeedback] = useState<Feedback>();
  const [pendingWrites, setPendingWrites] = useState(0);
  const application = applications.find((item) => item.id === applicationId);
  const edit = application && edits[application.id];
  const validation = { ...demoValidation, applications, expectedRevision: application?.revisions.at(-1)?.number,
    expectedDraftVersion: edit?.version ?? application?.draftVersion };
  const draft = application ? edit?.draft ?? currentDraft(application) : undefined;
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

  useEffect(() => {
    mounted.current = true;
    const refresh = () => { if (mounted.current) setSnapshot(readEnrollment()); };
    const onStorage = (event: StorageEvent) => {
      if (event.key === enrollmentStorageKey || event.key === null) refresh();
    };
    void updateEnrollment().then(refresh, () => {
      if (mounted.current) setSnapshot({ ...readEnrollment(), warning: "Salvataggio locale non disponibile. Conserva la scheda per mantenere la copia precedente." });
    });
    window.addEventListener("storage", onStorage);
    return () => {
      mounted.current = false;
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const persist = async (change?: (current: Application[]) => Application[], reset = false) => {
    setPendingWrites(count => count + 1);
    try {
      const next = await updateEnrollment(current => {
        if (!mounted.current) throw new Error("La sessione demo è cambiata.");
        return change?.(current) ?? current;
      }, reset);
      if (!mounted.current) return false;
      setSnapshot(next);
      return true;
    } catch (error) {
      if (!mounted.current) return false;
      setFeedback({ text: error instanceof Error && !(error instanceof DOMException) ? error.message
        : "Salvataggio non riuscito. Verifica l’archiviazione del browser.", error: true });
      return false;
    } finally {
      if (mounted.current) setPendingWrites(count => count - 1);
    }
  };
  const create = async (source?: string) => {
    if (!permissions.edit) return;
    let id: string | undefined;
    const saved = await persist(current => {
      const item = newApplication(current, source);
      if (!item) throw new Error("La richiesta selezionata non è convertibile.");
      id = item.id;
      return current.includes(item) ? current : [...current, item];
    });
    if (saved && id) navigate(detailPath(id));
  };
  const save = async (apply: (current: Application[]) => Application[], message: string) => {
    if (!(await persist(apply)) || !applicationId) return;
    setEdits((previous) => {
      const next = { ...previous };
      delete next[applicationId];
      return next;
    });
    setFeedback({ text: message });
  };
  const reset = async () => {
    if (!permissions.edit || !window.confirm("Ripristinare le pratiche iniziali di Iscrizioni per questo indirizzo locale?")) return;
    if (await persist(undefined, true)) {
      setEdits({});
      setFeedback({ text: "Dati demo ripristinati." });
    }
  };

  return <div className="enrollment">
    <p className="en-demo"><strong>Simulazione interna</strong><span>Pratiche e allegati sintetici. I salvataggi restano in questo browser.</span>
      {permissions.decide && <span>Admin demo · Consultazione e decisioni.</span>}</p>
    {pendingWrites > 0 && <p className="en-unsaved" aria-live="polite">Salvataggio in corso…</p>}
    {snapshot.warning && <p className="en-storage-warning" role="status">{snapshot.warning}</p>}
    {!applicationId ? <>
      {feedback && <p className={feedback.error ? "en-feedback en-error" : "en-feedback"} role={feedback.error ? "alert" : "status"}>{feedback.text}</p>}
      <ApplicationIndex applications={applications} create={create} reset={reset} canEdit={permissions.edit} />
    </> : application && draft
      ? <ApplicationDetail key={application.id} application={application} draft={draft} feedback={feedback} validation={validation} permissions={permissions}
          setDraft={(next) => {
            if (!permissions.edit || !isEditable(application.status)) return;
            setEdits(previous => ({ ...previous, [application.id]: {
              draft: next, version: previous[application.id]?.version ?? application.draftVersion ?? 0,
            } }));
            setFeedback(undefined);
          }}
          save={() => {
            if (!permissions.edit || !isEditable(application.status)) return;
            void save(current => current.map(item => {
              if (item.id !== application.id) return item;
              if (!isEditable(item.status) || (item.draftVersion ?? 0) !== (validation.expectedDraftVersion ?? 0))
                throw new Error("La pratica è cambiata in un’altra scheda. Riapri la bozza prima di salvare.");
              return { ...item, draft, draftVersion: (item.draftVersion ?? 0) + 1 };
            }), "Bozza salvata in questo browser.");
          }}
          run={(command) => {
            void save(current => {
              const latest = current.find(item => item.id === application.id);
              if (!latest) throw new Error("La pratica non è più disponibile.");
              const result = transitionEnrollmentDemo(role, latest, command, { ...validation, applications: current }, demoOnline);
              const updated = result.application;
              if (!updated) throw new Error(result.error);
              return updated === latest ? current : current.map(item => item.id === latest.id ? updated : item);
            }, "Pratica demo aggiornata.");
          }} />
      : <div className="en-panel en-form"><h2>Pratica demo non disponibile</h2><p>Puoi aprire una pratica presente nell’archivio demo di questo browser.</p><a className="en-link" href={indexPath}>Tutte le pratiche</a></div>}
  </div>;
}
