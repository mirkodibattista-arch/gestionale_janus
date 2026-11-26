import { useState, type ReactNode } from "react";
import { CheckCircle2, Circle, FileText } from "lucide-react";
import { Button } from "../../components/ui/button";
import { careers, offers, people, reasons, references } from "./enrollmentFixtures";
import { activationLabel, type enrollmentWorkflowPermissions, type Application, type Check, type Command, type Draft, type EvidenceStatus, type Section } from "./enrollmentModel";

import type { Phase as ValidationPhase, RuleStatus, ValidationOptions } from "./enrollmentValidation";

function Choice({ label, value, options, onChange, disabled }: {
  label: string; value: string; options: Record<string, string>; onChange: (value: string) => void; disabled?: boolean;
}) {
  return (
    <label className="field-wrap en-field">
      <span>{label}</span>
      <select className="field" value={value} onChange={(event) => onChange(event.target.value)} disabled={disabled}>
        <option value="">Seleziona…</option>
        {Object.entries(options).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
      </select>
    </label>
  );
}

const statusText: Record<RuleStatus, string> = {
  superato: "Superato", da_completare: "Da completare", bloccante: "Bloccante",
  derogabile: "Derogabile con autorizzazione", non_applicabile: "Non applicabile", non_configurato: "Non configurato",
};

export function Checklist({ checks, openSection }: { checks: Check[]; openSection: (section: Section) => void }) {
  return (
    <ul className="en-checklist">
      {checks.map(({ id, version, label, section, passed, status }) => (
        <li key={id} data-rule={id} data-status={status} data-passed={passed}>
          {status === "superato" ? <CheckCircle2 size={17} aria-hidden="true" /> : <Circle size={17} aria-hidden="true" />}
          <span><strong>{id} · v{version} · {statusText[status]}</strong>{label}</span>
          {!passed && <button type="button" onClick={() => openSection(section)}>Vai alla sezione</button>}
        </li>
      ))}
    </ul>
  );
}

function Phase({ phase, title, children }: { phase: string; title: string; children: ReactNode }) {
  return <div className="en-phase" data-phase={phase}><h3>{title}</h3>{children}</div>;
}

const fieldOptions = {
  identity: { risolta: "Identità verificata, nessun conflitto aperto", conflitto: "Possibile duplicato da verificare" },
  address: { residenza1: "Indirizzo di prova A", residenza2: "Indirizzo di prova B" },
  domicile: { uguale: "Coincide con la residenza", domicilio1: "Domicilio di prova C" },
  contact: { raggiungibile: "Recapito demo raggiungibile", assente: "Nessun recapito personale" },
  careerSource: { dichiarata: "Dichiarata", documentata: "Documentata" },
  document: { richiesto: "Richiesto", ricevuto: "Ricevuto", sostituire: "Da sostituire" },
  notice: { consegnata: "Consegnata · facsimile" },
  declaration: { acquisita: "Acquisita · facsimile" },
  signer: { studente: "Studente maggiorenne", referente: "Referente sintetico" },
};
const economyOptions = { da_verificare: "Da verificare", verificata: "Verificata · simulazione" };
const evidenceOptions = { pending: "Da acquisire o verificare", verified: "Verificato · simulazione", invalid: "Non valido" };

export function EnrollmentSections({ section, application, draft, editable, setDraft, run, openSection, checks, validation, permissions }: {
  section: Section;
  application: Application;
  draft: Draft;
  editable: boolean;
  setDraft: (draft: Draft) => void;
  run: (command: Command) => void;
  openSection: (section: Section) => void;
  checks: Record<ValidationPhase, Check[]>;
  validation: ValidationOptions;
  permissions: ReturnType<typeof enrollmentWorkflowPermissions>;
}) {
  const [reason, setReason] = useState("");
  const [preview, setPreview] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const reviewing = application.status === "in_verifica";
  const isActivatable = application.status === "approvata" && !application.activation.reference;
  const canIntegrate = permissions.edit && (reviewing || isActivatable);
  const canDecide = reviewing && permissions.decide;
  const activeRule = (id: string) => checks.activation.some(check => check.id === id && check.applicability === "si");
  const evidence = (field: "contract" | "deferral" | "prerequisite", label: string) =>
    <Choice label={label} options={evidenceOptions} value={application.activation[field] ?? "pending"}
      disabled={!(field === "prerequisite" ? permissions.education : permissions.finance) || !isActivatable} onChange={value => {
        if (Object.hasOwn(evidenceOptions, value)) run({ type: "evidence", field, value: value as EvidenceStatus });
      }} />;
  const updated = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft({ ...draft, [key]: value });
  const choice = (key: Extract<keyof Draft, keyof typeof fieldOptions> | "person" | "requested" | "proposed", label: string, options: Record<string, string>) =>
    <Choice label={label} value={draft[key]} options={options} onChange={(value) => updated(key, value)} disabled={!editable} />;

  const approvedProfile = application.revisions.at(-1)?.validation;

  switch (section) {
    case "Anagrafica":
      return <>
        <p className="en-description">I profili sono precompilati con valori sintetici.</p>
        <div className="en-fields">
          <Choice label="Profilo anagrafico" value={draft.person} options={people} disabled={!editable}
            onChange={(person) => setDraft({ ...draft, person, identity: person === "duplicato" ? "conflitto" : "" })} />
          {choice("identity", "Esito identità", fieldOptions.identity)}
        </div>
        {draft.person && <dl className="en-facts">
          <div><dt>Identificativo</dt><dd>ID-DEMO-{draft.person === "minore" ? "02" : draft.person === "duplicato" ? "03" : "01"}</dd></div>
          <div><dt>Fascia d’età</dt><dd>{draft.person === "minore" ? "Minorenne" : "Maggiorenne"}</dd></div>
          <div><dt>Fonte della pratica</dt><dd>{application.origin ? "Orientamento demo · " + application.origin : "Inserimento manuale demo"}</dd></div>
        </dl>}
      </>;
    case "Residenza e recapiti":
      return <>
        <div className="en-fields">
          {choice("address", "Residenza", fieldOptions.address)}
          {choice("domicile", "Domicilio", fieldOptions.domicile)}
          {choice("contact", "Recapito personale", fieldOptions.contact)}
        </div>
        {draft.person === "minore" && <p className="en-description">Il recapito personale è facoltativo se un referente è raggiungibile.</p>}
      </>;
    case "Genitori e tutori":
      return <>
        <p className="en-description">Scegli i referenti, la qualifica e la disponibilità del recapito. La rappresentanza viene verificata durante il controllo della pratica.</p>
        <div className="en-fields">{Object.entries(references).map(([id, name]) => <Choice key={id} label={name}
          value={draft.references[id] ?? ""} disabled={!editable}
          options={{ raggiungibile: "Genitore · raggiungibile", tutore: "Tutore · raggiungibile", non_raggiungibile: "Referente · recapito da verificare" }}
          onChange={(value) => updated("references", { ...draft.references, [id]: value })} />)}</div>
        <p className="en-description">Rappresentanza: {application.review.representative ? "verificata nella simulazione" : "da verificare se richiesta"}.</p>
      </>;
    case "Carriera scolastica":
      return <>
        <fieldset className="en-options" disabled={!editable}>
          <legend>Percorsi precedenti</legend>
          {Object.entries(careers).map(([id, name]) => <label key={id}>
            <input type="checkbox" checked={draft.career.includes(id)} onChange={(event) =>
              updated("career", event.target.checked ? [...draft.career, id] : draft.career.filter((entry) => entry !== id))} />{name}
          </label>)}
        </fieldset>
        {choice("careerSource", "Provenienza delle informazioni", fieldOptions.careerSource)}
        <p className="en-description">Valutazione Didattica: {application.review.education ? "completata nella simulazione" : "da completare"}.</p>
      </>;
    case "Percorso JANUS":
      return <>
        <div className="en-fields">
          {choice("requested", "Offerta richiesta", offers)}
          {choice("proposed", "Proposta didattica", offers)}
        </div>
        <p className="en-description">Offerta approvata: {application.approvedRevision ? offers[draft.proposed as keyof typeof offers] : "in attesa di decisione"}.</p>
      </>;
    case "Documenti":
      return <>
        {choice("document", "Facsimile di identità", fieldOptions.document)}
        <div className="en-actions">
          <Button type="button" variant="secondary" size="small" onClick={() => setPreview(!preview)} aria-expanded={preview}><FileText size={16} aria-hidden="true" />{preview ? "Chiudi facsimile" : "Apri facsimile"}</Button>
          <span>{application.review.document ? "Documento verificato" : "Documento da verificare"}</span>
        </div>
        {preview && <div className="en-facsimile"><strong>FACSIMILE · IDENTITÀ DEMO</strong><p>Pratica {application.id}</p><p>Documento di esempio per la verifica interna.</p></div>}
      </>;
    case "Privacy e dichiarazioni":
      return <>
        <div className="en-fields">
          {choice("notice", "Informativa demo v1", fieldOptions.notice)}
          {choice("declaration", "Dichiarazione demo v1", fieldOptions.declaration)}
          {choice("signer", "Firmatario sintetico", fieldOptions.signer)}
        </div>
        <fieldset className="en-options" disabled={!editable}>
          <legend>Consensi facoltativi</legend>
          <label><input type="checkbox" checked={draft.marketing} onChange={(event) => updated("marketing", event.target.checked)} />Marketing</label>
          <label><input type="checkbox" checked={draft.images} onChange={(event) => updated("images", event.target.checked)} />Uso delle immagini</label>
        </fieldset>
      </>;
    case "Riepilogo":
      return <Phase phase="presentation" title="Checklist di presentazione">
        <p className="en-description">La presentazione salva una revisione della pratica per la verifica.</p>
        {approvedProfile && <p className="en-description">Profilo della revisione {approvedProfile.profileId} · v{approvedProfile.profileVersion}</p>}
        <dl className="en-facts">
          <div><dt>Profilo</dt><dd>{people[draft.person as keyof typeof people] ?? "Da selezionare"}</dd></div>
          <div><dt>Offerta richiesta</dt><dd>{offers[draft.requested as keyof typeof offers] ?? "Da selezionare"}</dd></div>
        </dl>
        <Checklist checks={checks.presentation} openSection={openSection} />
        {editable && <Button type="button" onClick={() => run({ type: "present", draft })}>{application.status === "integrazione" ? "Ripresenta la domanda" : "Presenta la domanda"}</Button>}
      </Phase>;
    case "Verifica e approvazione":
      return <Phase phase="approval" title="Checklist di approvazione">
        {permissions.edit && application.status === "presentata" && <Button type="button" onClick={() => run({ type: "review" })}>Avvia la verifica</Button>}
        <fieldset className="en-options" disabled={!reviewing}>
          <legend>Controlli della revisione</legend>
          <label><input type="checkbox" disabled={!permissions.edit} checked={application.review.office} onChange={(event) => run({ type: "check", check: "office", passed: event.target.checked })} />Verifica di Segreteria</label>
          <label><input type="checkbox" disabled={!permissions.education} checked={application.review.education} onChange={(event) => run({ type: "check", check: "education", passed: event.target.checked })} />Valutazione Didattica</label>
          <label><input type="checkbox" disabled={!permissions.edit} checked={application.review.document} onChange={(event) => run({ type: "check", check: "document", passed: event.target.checked })} />Verifica facsimile di identità</label>
          {checks.approval.some(check => check.id === "APP-05" && check.applicability === "si") && <label><input type="checkbox" disabled={!permissions.edit} checked={application.review.representative} onChange={(event) => run({ type: "check", check: "representative", passed: event.target.checked })} />Verifica rappresentanza</label>}
        </fieldset>
        <Checklist checks={checks.approval} openSection={openSection} />
        {(canIntegrate || canDecide) && <>
          <Choice label={permissions.decide ? "Motivo del rifiuto" : "Motivo dell’integrazione"} value={reason} options={Object.fromEntries(reasons.map((item) => [item, item]))} onChange={setReason} />
          <p className="en-description">{permissions.decide ? "La decisione demo è registrata come Admin." : "La Segreteria può richiedere un’integrazione. La decisione spetta all’Admin."}</p>
          <div className="en-actions">
            {canDecide && <Button type="button" onClick={() => run({ type: "approve" })}>Simula approvazione</Button>}
            {canIntegrate && <Button type="button" variant="secondary" onClick={() => run({ type: "integrate", reason })}>Richiedi integrazione</Button>}
            {canDecide && <Button type="button" variant="secondary" onClick={() => run({ type: "reject", reason })}>Simula rifiuto</Button>}
          </div>
        </>}
        {application.decision && <p className="en-description">Decisione · {application.decision.actor} · Revisione {application.decision.revision}</p>}
        {application.events.length > 0 && <div className="en-history"><h4>Storico della pratica</h4><ol>
          {application.events.map(({ label, revision }, index) => <li key={index}><strong>Revisione {revision}</strong> · {label}</li>)}
        </ol></div>}
      </Phase>;
    case "Attivazione":
      return <Phase phase="activation" title="Checklist di attivazione">
        <p className="en-description">{activationLabel(application, validation)}{application.activation.reference ? " · " + application.activation.reference : ""}</p>
        {activeRule("ATT-04") && <p className="en-description">Verifica economica simulata con dati sintetici.</p>}
        {activeRule("ATT-04") && <Choice label="Condizione economica" options={economyOptions} value={application.activation.economy}
          disabled={!permissions.finance || !isActivatable}
          onChange={(value) => {
            if (Object.hasOwn(economyOptions, value)) run({ type: "economy", condition: value as Application["activation"]["economy"] });
          }} />}
        {activeRule("ATT-03") && evidence("contract", "Condizione contrattuale demo")}
        {activeRule("ATT-05") && evidence("deferral", "Accordo di dilazione demo")}
        {activeRule("ATT-08") && evidence("prerequisite", "Prerequisito didattico demo")}
        {application.status === "approvata" && !application.activation.reference && <label className="en-options">
          <input type="checkbox" disabled={!permissions.activate} checked={application.activation.identityConfirmed ?? (draft.identity === "risolta")}
            onChange={(event) => run({ type: "identity", confirmed: event.target.checked })} />
          Identità confermata e conflitti risolti · simulazione
        </label>}
        <Checklist checks={checks.activation} openSection={openSection} />
        {permissions.activate && isActivatable && (confirm
          ? <div className="en-actions">
              <Button type="button" onClick={() => { run({ type: "activate" }); setConfirm(false); }}>Conferma esito demo</Button>
              <Button type="button" variant="secondary" onClick={() => setConfirm(false)}>Annulla</Button>
            </div>
          : <Button type="button" onClick={() => setConfirm(true)}>Simula attivazione</Button>)}
      </Phase>;
  }
}
