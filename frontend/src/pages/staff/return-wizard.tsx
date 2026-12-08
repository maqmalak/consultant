/**
 * Staff Tax Return wizard: Client & Year → Taxpayer → Income → Deductions → Tax paid → Wealth → Documents →
 * Calculation → Validation → Workflow. Autosaves while the return is in preparation; every rule is re-checked
 * on the server (services/workflow.py), so the buttons here are conveniences, not the security boundary.
 */
import {
  AlertTriangle, CalendarClock, Calculator, Check, CheckCircle2, CircleDashed, Download, ExternalLink, FileCheck2, FileText, IdCard, MapPin, Package,
  ImageIcon, MessageCircle, Phone, PhoneCall, Save, SlidersHorizontal, UserCheck, UserPen, X, type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import useSWR from "swr";
import { ChildTable, type Col } from "@/components/common/child-table";
import { FileUpload } from "@/components/common/file-upload";
import { FilingProgress } from "@/components/common/filing-progress";
import { StateBadge } from "@/components/common/state-badge";
import { ErrorState, InlineError, Loading } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, SelectInput, TextArea, TextInput } from "@/components/ui/field";
import { useAuth } from "@/hooks/useAuth";
import { downloadUrl, M, staff, type ChecklistItem, type WhatsAppFile } from "@/lib/api";
import { cn } from "@/lib/cn";
import { money } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { apiCall, apiGet, humanizeError, http } from "@/services/frappe";
import { MyDetails } from "../client/details";
import { QUESTIONS } from "../client/return";
import { RejectDialog } from "./queue";

type Doc = Record<string, any>;
type Meta = Record<string, Record<string, { options?: string; fieldtype: string; label: string }>>;

const EDITABLE = ["Documents Pending", "Draft", "Changes Required"];
const STEPS = [
  ["client", "Client & Year"], ["taxpayer", "Taxpayer info"], ["income", "Income"], ["deductions", "Deductions & credits"],
  ["paid", "Tax deducted / paid"], ["wealth", "Assets, liabilities & expenses"], ["documents", "Documents"],
  ["calculation", "Calculation"], ["validation", "Validation checklist"], ["workflow", "Review · approve · file"],
] as const;
type Step = (typeof STEPS)[number][0];

/** frappe.desk.form.load.getdoctype returns {docs} at top level (not under message). */
async function loadMeta(): Promise<Meta> {
  const res = await http.get("/api/method/frappe.desk.form.load.getdoctype", { params: { doctype: "Tax Return" } });
  const docs = (res.data?.docs ?? []) as any[];
  const out: Meta = {};
  for (const d of docs) out[d.name] = Object.fromEntries((d.fields ?? []).map((f: any) => [f.fieldname, f]));
  return out;
}

function opts(meta: Meta | undefined, doctype: string, field: string, blank = false): string[] {
  const o = (meta?.[doctype]?.[field]?.options ?? "").split("\n");
  return blank ? o : o.filter(Boolean);
}

const fmtDay = (d?: string | null) => (d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—");
const initialsOf = (n?: string) => (n ?? "").replace(/\(.*?\)/g, "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "?";

/** Who the return is for, which year, the engagement and the team — the first thing staff see on a return. */
function ClientYearCard({ doc, ov }: { doc: Doc; ov: any }) {
  const c = ov?.client ?? {};
  const year = c.year ?? {};
  const due = year.return_due_date ? Math.ceil((new Date(year.return_due_date).getTime() - Date.now()) / 86_400_000) : null;
  const filed = ["Submitted to FBR", "Acknowledged", "Closed"].includes(doc.workflow_state);
  const filer = String(c.fbr_registration_status ?? "");
  const team: [string, string | null][] = [["Consultant", c.team?.consultant], ["Reviewer", c.team?.reviewer], ["Approver", c.team?.approver], ["Filing officer", c.team?.filing_officer]];
  const tiles: [LucideIcon, string, React.ReactNode, React.ReactNode?][] = [
    [FileText, "Return", <>{doc.return_type}{doc.return_type === "Revised" && doc.amended_from ? <span className="text-muted-foreground"> of {doc.amended_from}</span> : null}</>, <span dir="ltr">{doc.name}</span>],
    [Package, "Engagement", ov?.engagement ? <>{ov.engagement.service_package ?? ov.engagement.name}</> : <span className="text-muted-foreground">No engagement</span>,
      ov?.engagement ? <span className="inline-flex items-center gap-2">{money(ov.engagement.net_fee)} <StateBadge state={ov.engagement.payment_status} /></span> : null],
    [IdCard, "Identifiers", <span dir="ltr">{c.cnic_masked || "CNIC —"}</span>, <span dir="ltr">NTN {c.ntn || "—"}</span>],
    [Phone, "Contact", <span dir="ltr">{c.mobile || "—"}</span>, <span className="truncate" dir="ltr">{c.email || "no email"}</span>],
  ];
  return (
    <section className="overflow-hidden rounded-2xl border bg-card shadow-sm">
      <div className="relative overflow-hidden border-b bg-gradient-to-br from-[#d4af37]/15 via-[#d4af37]/5 to-transparent p-5 sm:p-6">
        <div aria-hidden className="pointer-events-none absolute -end-16 -top-16 h-48 w-48 rounded-full bg-[#d4af37]/15 blur-3xl" />
        <div className="relative flex flex-wrap items-start justify-between gap-5">
          <div className="flex min-w-0 items-center gap-4">
            <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-[#f3d77a] via-[#d4af37] to-[#9c7a22] text-lg font-bold text-[#141416] shadow-lg">{initialsOf(doc.client_name)}</span>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-[#8a6914] dark:text-[#f3d77a]">Client</p>
              <Link to={`/staff/clients/${doc.tax_client}`} className="block truncate font-display text-2xl font-semibold hover:underline">{doc.client_name}</Link>
              {c.business_name && <p className="truncate text-sm text-muted-foreground">{c.business_name}</p>}
              <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] font-medium">
                {c.client_type && <span className="rounded-full border bg-card px-2.5 py-0.5">{c.client_type}</span>}
                {c.city && <span className="inline-flex items-center gap-1 rounded-full border bg-card px-2.5 py-0.5"><MapPin className="h-3 w-3" />{c.city}</span>}
                {filer && <span className={cn("rounded-full px-2.5 py-0.5", filer.startsWith("Filer") ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : "bg-amber-500/15 text-amber-800 dark:text-amber-300")}>{filer.replace(" (Active Taxpayer)", " · ATL")}</span>}
                {c.has_portal && <span className="inline-flex items-center gap-1 rounded-full border bg-card px-2.5 py-0.5"><Check className="h-3 w-3" /> Portal</span>}
                {c.whatsapp_opt_in ? <span className="rounded-full bg-[#25D366]/15 px-2.5 py-0.5 text-[#128C7E] dark:text-[#25D366]">WhatsApp ✓</span> : null}
              </div>
            </div>
          </div>
          <div className="rounded-2xl border bg-card px-5 py-3 text-end shadow-sm">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Tax year</p>
            <p className="font-display text-3xl font-bold text-[#b8912a] dark:text-[#f3d77a]">{doc.tax_year}</p>
            <p className="text-xs text-muted-foreground">{fmtDay(doc.period_from || year.start_date)} – {fmtDay(doc.period_to || year.end_date)}</p>
            {year.return_due_date && (
              <p className={cn("mt-1.5 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
                filed ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : due != null && due < 0 ? "bg-muted text-muted-foreground" : due != null && due <= 14 ? "bg-rose-500/15 text-rose-700 dark:text-rose-300" : "bg-[#d4af37]/15 text-[#8a6914] dark:text-[#f3d77a]")}>
                <CalendarClock className="h-3 w-3" /> {filed ? "Filed" : due != null && due < 0 ? `Due date passed (${fmtDay(year.return_due_date)})` : `Due ${fmtDay(year.return_due_date)} · ${due} days`}
              </p>
            )}
          </div>
        </div>
      </div>
      <div className="grid gap-px bg-border sm:grid-cols-2 xl:grid-cols-4">
        {tiles.map(([Icon, label, main, sub]) => (
          <div key={label} className="flex min-w-0 items-start gap-3 bg-card p-4">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Icon className="h-4 w-4" /></span>
            <div className="min-w-0 text-sm">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</p>
              <p className="truncate font-semibold">{main}</p>
              {sub && <p className="truncate text-xs text-muted-foreground">{sub}</p>}
            </div>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t bg-muted/30 px-4 py-3">
        {team.map(([role, person]) => (
          <div key={role} className="flex items-center gap-2">
            <span className={cn("grid h-7 w-7 place-items-center rounded-full text-[10px] font-bold", person ? "bg-primary/15 text-primary" : "border border-dashed text-muted-foreground")}>{person ? initialsOf(person) : "–"}</span>
            <span className="text-xs leading-tight"><span className="block text-muted-foreground">{role}</span><span className="font-medium">{person ?? "Not assigned"}</span></span>
          </div>
        ))}
        <Link to={`/staff/clients/${doc.tax_client}`} className="ms-auto text-xs font-semibold text-primary hover:underline">Client page →</Link>
      </div>
    </section>
  );
}

function Section({ title, children, hint }: { title: string; children: React.ReactNode; hint?: string }) {
  return (
    <section className="form-card">
      <div className="form-card-head">{title}</div>
      <div className="form-card-body space-y-4">{hint && <p className="text-sm text-muted-foreground">{hint}</p>}{children}</div>
    </section>
  );
}

export function ReturnWizard() {
  const { name = "" } = useParams();
  const { hasRole } = useAuth();
  const { data: meta } = useSWR<Meta>("meta:Tax Return", loadMeta, { revalidateOnFocus: false });
  const { data: server, error, isLoading, mutate } = useSWR<Doc>(["doc", name],
    () => http.get(`/api/resource/Tax Return/${encodeURIComponent(name)}`).then((r) => r.data.data));
  const overview = useApi<Record<string, any>>(`${M.STAFF}.return_overview`, { tax_return: name });
  const { data: sections } = useSWR("wht-sections", () => apiGet<any>("frappe.client.get_list",
    { doctype: "Withholding Tax Section", fields: JSON.stringify(["name", "section_code", "description"]), limit_page_length: 100 }));

  const [doc, setDoc] = useState<Doc | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);
  const [step, setStep] = useState<Step>("client");
  const timer = useRef<number>();

  useEffect(() => { if (server && !dirty) setDoc(server); }, [server, dirty]);
  // the questionnaire as answered on screen (not yet saved for on-behalf staff); "What the client told us" follows it live
  const [answers, setAnswers] = useState<Record<string, number> | null>(null);
  useEffect(() => { if (server) setAnswers(answersOf(server)); }, [server]);
  const editable = !!doc && EDITABLE.includes(doc.workflow_state) && hasRole("Tax Consultant", "Tax Admin", "System Manager");
  const canEnter = !!doc && DETAILS_STATES.includes(doc.workflow_state) && hasRole(...ON_BEHALF_ROLES);

  const save = useCallback(async (d?: Doc) => {
    const current = d ?? doc;
    if (!current) return;
    setSaving(true);
    setSaveError(null);
    try {
      const saved = await apiCall<Doc>("frappe.client.save", { doc: current });
      setDoc(saved);
      setDirty(false);
      await mutate(saved, { revalidate: false });
      void overview.mutate();
    } catch (e) {
      setSaveError(e);
    } finally {
      setSaving(false);
    }
  }, [doc, mutate, overview]);

  const change = (patch: Doc) => {
    setDoc((d) => ({ ...(d as Doc), ...patch }));
    setDirty(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setAutosave((n) => n + 1), 2500);
  };
  const [autosave, setAutosave] = useState(0);
  useEffect(() => { if (autosave && dirty && editable && !saving) void save(); }, [autosave]); // eslint-disable-line react-hooks/exhaustive-deps

  const whtOptions = useMemo(() => ["", ...((sections ?? []) as any[]).map((s) => s.name)], [sections]);

  if (isLoading || !doc) return error ? <div className="page-container"><ErrorState error={error} onRetry={() => void mutate()} /></div> : <Loading />;
  const ov = overview.data;
  const T = (table: string) => `Tax Return ${table}`;
  const cols: Record<string, Col[]> = {
    income_sources: [
      { fieldname: "income_category", label: "Category", type: "select", options: opts(meta, "Tax Return Income Source", "income_category"), required: true },
      { fieldname: "payer_or_employer", label: "Payer / employer", type: "data" },
      { fieldname: "tax_treatment", label: "Treatment", type: "select", options: opts(meta, "Tax Return Income Source", "tax_treatment") },
      { fieldname: "gross_amount", label: "Gross", type: "currency", required: true },
      { fieldname: "exempt_amount", label: "Exempt", type: "currency" },
      { fieldname: "taxable_amount", label: "Taxable (auto)", type: "currency" },
      { fieldname: "tax_rate_percent", label: "Rate % (final/separate)", type: "percent" },
    ],
    deduction_lines: [
      { fieldname: "deduction_type", label: "Type", type: "select", options: opts(meta, "Tax Return Deduction", "deduction_type") },
      { fieldname: "description", label: "Description", type: "data" },
      { fieldname: "section_reference", label: "Section", type: "data", width: "90px" },
      { fieldname: "amount", label: "Amount", type: "currency", required: true },
    ],
    credit_lines: [
      { fieldname: "credit_type", label: "Type", type: "select", options: opts(meta, "Tax Return Credit", "credit_type") },
      { fieldname: "eligible_amount", label: "Eligible amount", type: "currency" },
      { fieldname: "credit_amount", label: "Credit claimed", type: "currency" },
    ],
    withholding_lines: [
      { fieldname: "section", label: "Section", type: "select", options: whtOptions },
      { fieldname: "payer", label: "Payer / agent", type: "data" },
      { fieldname: "payer_ntn", label: "Payer NTN", type: "data" },
      { fieldname: "amount", label: "Tax deducted", type: "currency", required: true },
    ],
    advance_tax_lines: [
      { fieldname: "cpr_no", label: "CPR no.", type: "data", required: true },
      { fieldname: "payment_date", label: "Date", type: "date" },
      { fieldname: "section", label: "Section", type: "data", width: "80px" },
      { fieldname: "amount", label: "Amount", type: "currency", required: true },
    ],
    asset_lines: [
      { fieldname: "asset_type", label: "Asset", type: "select", options: opts(meta, "Tax Return Asset", "asset_type") },
      { fieldname: "description", label: "Description", type: "data" },
      { fieldname: "acquisition_date", label: "Acquired", type: "date" },
      { fieldname: "cost_value", label: "Cost / value", type: "currency", required: true },
    ],
    liability_lines: [
      { fieldname: "liability_type", label: "Liability", type: "select", options: opts(meta, "Tax Return Liability", "liability_type") },
      { fieldname: "creditor", label: "Creditor", type: "data" },
      { fieldname: "amount", label: "Amount", type: "currency", required: true },
    ],
    personal_expense_lines: [
      { fieldname: "expense_type", label: "Expense", type: "select", options: opts(meta, "Tax Return Personal Expense", "expense_type") },
      { fieldname: "description", label: "Description", type: "data" },
      { fieldname: "amount", label: "Amount", type: "currency", required: true },
    ],
  };
  const table = (field: string, totalOf = "amount", hint?: string) => (
    <ChildTable cols={cols[field]} rows={doc[field] ?? []} readOnly={!editable} totalOf={totalOf} emptyHint={hint}
      onChange={(rows) => change({ [field]: rows.map((r, i) => ({ ...r, idx: i + 1, doctype: T(field), parentfield: field })) })} />
  );

  // what is still missing (client-side preview; the server enforces the real rules)
  const missing: string[] = [];
  if (!doc.income_sources?.length) missing.push("At least one income source");
  if (ov?.documents && ov.documents.total > ov.documents.verified) missing.push(`${ov.documents.total - ov.documents.verified} required document(s) not verified`);
  if (!ov?.calculation_current) missing.push("Calculation is out of date — recalculate");
  if (doc.wealth_statement_required && !doc.asset_lines?.length) missing.push("Wealth statement has no assets");
  for (const r of doc.income_sources ?? []) {
    if (["Final / Fixed", "Separate Block"].includes(r.tax_treatment) && !Number(r.tax_rate_percent) && Number(r.gross_amount))
      missing.push(`${r.income_category}${r.payer_or_employer ? ` (${r.payer_or_employer})` : ""}: enter its tax rate from the Finance Act — without it no tax is charged but its withholding still counts`);
  }
  for (const c of doc.credit_lines ?? []) if (Number(c.eligible_amount) && !Number(c.credit_amount)) missing.push(`${c.credit_type}: the credit amount is still 0`);
  const noSection = (doc.withholding_lines ?? []).filter((w: any) => !w.section).length;
  if (noSection) missing.push(`${noSection} withholding line(s) have no tax section (e.g. 149 salary, 151 bank profit)`);
  if (ov?.engagement && !["Paid", "Waived"].includes(ov.engagement.payment_status)) missing.push(`Fee ${ov.engagement.payment_status.toLowerCase()} (check firm payment policy)`);

  const stepDone: Record<Step, boolean> = {
    client: true, taxpayer: !!doc.taxpayer_type, income: !!doc.income_sources?.length, deductions: true,
    paid: !!(doc.withholding_lines?.length || doc.advance_tax_lines?.length), wealth: !doc.wealth_statement_required || !!doc.asset_lines?.length,
    documents: !!ov?.documents && ov.documents.total === ov.documents.verified, calculation: !!ov?.calculation_current,
    validation: missing.length === 0, workflow: ["Acknowledged", "Closed"].includes(doc.workflow_state),
  };

  return (
    <div className="page-container space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            <Link to={`/staff/clients/${doc.tax_client}`} className="hover:underline">{doc.client_name}</Link> · Tax year {doc.tax_year}
            {doc.return_type === "Revised" ? ` · Revised (of ${doc.amended_from})` : ""}
          </p>
          <h1 className="mt-1 flex flex-wrap items-center gap-2 text-2xl font-semibold">{doc.name} <StateBadge state={doc.workflow_state} /></h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground" aria-live="polite">
            {saving ? "Saving…" : dirty ? "Unsaved changes" : editable ? "All changes saved" : "Read-only in this state"}
          </span>
          {editable && <Button size="default" variant="outline" loading={saving} disabled={!dirty} onClick={() => void save()}><Save className="h-4 w-4" /> Save draft</Button>}
          <Link to={`/staff/returns/${doc.name}/simulator`} className="inline-flex h-9 items-center gap-1.5 rounded-md border-[1.5px] border-[#d4af37]/50 bg-[#d4af37]/10 px-3 text-sm font-semibold text-[#8a6914] hover:bg-[#d4af37]/20 dark:text-[#f3d77a]"><SlidersHorizontal className="h-4 w-4" /> Simulator</Link>
          <a href={`/app/tax-return/${doc.name}`} className="inline-flex h-9 items-center gap-1 rounded-md px-3 text-sm text-muted-foreground hover:bg-accent">Desk <ExternalLink className="h-3.5 w-3.5" /></a>
        </div>
      </div>
      <InlineError error={saveError} />
      {doc.approval_status === "Invalidated" && (
        <p className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
          <AlertTriangle className="h-4 w-4 text-amber-600" /> Figures changed after approval — the approval was cancelled and the return went back to review.</p>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-[250px_1fr]">
        <div className="space-y-4">
        <nav aria-label="Steps" className="flex gap-1 overflow-x-auto lg:flex-col">
          {STEPS.map(([key, label], i) => (
            <button key={key} onClick={() => setStep(key)} aria-current={step === key ? "step" : undefined}
              className={cn("flex shrink-0 items-center gap-2 rounded-md px-3 py-2 text-start text-sm transition",
                step === key ? "bg-primary text-primary-foreground" : "hover:bg-accent")}>
              {stepDone[key] ? <CheckCircle2 className={cn("h-4 w-4", step === key ? "" : "text-success")} /> : <CircleDashed className="h-4 w-4 opacity-60" />}
              <span className="whitespace-nowrap">{i + 1}. {label}</span>
            </button>
          ))}
        </nav>
        {ov && <FilingProgress className="hidden lg:block" step={ov.step} dates={ov.step_dates}
          problem={["Changes Required", "Filing Error"].includes(doc.workflow_state)} title="Client journey" />}
        </div>

        <div className="min-w-0 space-y-5">
          {step === "client" && (
            <>
              <ClientYearCard doc={doc} ov={ov} />
              <QuestionnaireCard doc={doc} editable={editable} canEnter={canEnter} change={change}
                answers={answers ?? answersOf(doc)} setAnswers={setAnswers}
                rebuild={async () => { await save(); await staff.regenerateChecklist(doc.name); void overview.mutate(); }}
                onDone={async () => { await mutate(); void overview.mutate(); }} />
              <ClientDetailsPanel doc={doc} editable={editable} canEnter={canEnter}
                questions={editable ? answersOf(doc) : answers ?? answersOf(doc)}
                beforeSave={async () => {
                  // keep the answers and the details in step: save what the questionnaire shows first
                  if (editable) { if (dirty) await save(); return; }
                  const now = answers ?? answersOf(doc);
                  if (QUESTIONS.some(([k]) => now[k] !== (doc[k] ? 1 : 0))) await staff.saveAnswersForClient(doc.name, now);
                }}
                onDone={async () => { await mutate(); void overview.mutate(); }} />
            </>
          )}

          {step === "taxpayer" && (
            <Section title="Taxpayer information">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Taxpayer type" hint="Decides which slab setting applies">{(id) => (
                  <SelectInput id={id} disabled={!editable} value={doc.taxpayer_type ?? ""} onChange={(e) => change({ taxpayer_type: e.target.value })}>
                    {opts(meta, "Tax Return", "taxpayer_type").map((o) => <option key={o}>{o}</option>)}
                  </SelectInput>)}</Field>
                <Field label="Tax regime">{(id) => <TextInput id={id} disabled={!editable} value={doc.tax_regime ?? ""} onChange={(e) => change({ tax_regime: e.target.value })} placeholder="Normal Tax Regime" />}</Field>
                {(["assigned_consultant", "reviewer", "approver", "filing_officer"] as const).map((f) => (
                  <Field key={f} label={f.replace("_", " ").replace(/^\w/, (c) => c.toUpperCase())}>{(id) => (
                    <TextInput id={id} disabled={!editable} value={doc[f] ?? ""} onChange={(e) => change({ [f]: e.target.value })} placeholder="user@…" />)}</Field>
                ))}
              </div>
            </Section>
          )}

          {step === "income" && <Section title="Income sources" hint="Taxable defaults to gross − exempt. Final / separate-block income needs its Finance Act rate.">{table("income_sources", "gross_amount", "Add salary, business, rent, profit on debt…")}</Section>}
          {step === "deductions" && (
            <>
              <Section title="Deductible allowances">{table("deduction_lines")}</Section>
              <Section title="Tax credits">{table("credit_lines", "credit_amount")}</Section>
            </>
          )}
          {step === "paid" && (
            <>
              <Section title="Tax deducted / withholding" hint="Match each line with its certificate in Documents.">{table("withholding_lines")}</Section>
              <Section title="Advance tax paid (CPR)">{table("advance_tax_lines")}</Section>
            </>
          )}
          {step === "wealth" && (
            <>
              <Section title="Assets">{table("asset_lines", "cost_value")}</Section>
              <Section title="Liabilities">{table("liability_lines")}</Section>
              <Section title="Personal expenses">{table("personal_expense_lines")}</Section>
              <Section title="Reconciliation">
                <div className="grid gap-4 sm:grid-cols-3 text-sm">
                  <p>Net wealth (this year): <b>{money(doc.net_wealth)}</b></p>
                  <Field label="Net wealth last year">{(id) => (
                    <TextInput id={id} type="number" disabled={!editable} value={doc.net_wealth_previous_year ?? 0}
                      onChange={(e) => change({ net_wealth_previous_year: Number(e.target.value) })} />)}</Field>
                  <p>Increase: <b>{money((doc.net_wealth ?? 0) - (doc.net_wealth_previous_year ?? 0))}</b></p>
                </div>
              </Section>
            </>
          )}

          {step === "documents" && <DocumentsStep name={doc.name} taxClient={doc.tax_client} clientName={doc.client_name} items={ov?.checklist ?? []} onChange={() => void overview.mutate()} />}
          {step === "calculation" && <CalculationStep doc={doc} ov={ov} dirty={dirty} save={save} onDone={async () => { await mutate(); void overview.mutate(); }} />}
          {step === "validation" && (
            <Section title="Validation checklist">
              {missing.length === 0 ? (
                <p className="flex items-center gap-2 text-sm text-success"><CheckCircle2 className="h-5 w-5" /> Ready for review.</p>
              ) : (
                <ul className="space-y-2">
                  {missing.map((m) => <li key={m} className="flex items-center gap-2 text-sm"><AlertTriangle className="h-4 w-4 text-amber-600" /> {m}</li>)}
                </ul>
              )}
              <p className="text-xs text-muted-foreground">The server re-checks every rule when you submit.</p>
            </Section>
          )}
          {step === "workflow" && <WorkflowStep doc={doc} ov={ov} onDone={async () => { await mutate(); void overview.mutate(); }} />}

          <div className="flex justify-between">
            <Button variant="ghost" disabled={step === STEPS[0][0]} onClick={() => setStep(STEPS[Math.max(0, STEPS.findIndex(([k]) => k === step) - 1)][0])}>Back</Button>
            <Button variant="outline" disabled={step === STEPS[STEPS.length - 1][0]}
              onClick={async () => { if (dirty && editable) await save(); setStep(STEPS[Math.min(STEPS.length - 1, STEPS.findIndex(([k]) => k === step) + 1)][0]); }}>Next</Button>
          </div>
        </div>
      </div>
    </div>
  );
}

const VERIFY_ROLES = ["System Manager", "Tax Admin", "Tax Consultant", "Tax Reviewer", "Tax Approver", "Filing Officer"];
const RECEIVED_VIA = ["WhatsApp", "Email", "In person", "Courier"];
const VIA_TONE: Record<string, string> = { WhatsApp: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400", Portal: "bg-sky-500/15 text-sky-700 dark:text-sky-400",
  Email: "bg-violet-500/15 text-violet-700 dark:text-violet-400", "In person": "bg-amber-500/15 text-amber-700 dark:text-amber-400", Courier: "bg-slate-500/15 text-slate-600 dark:text-slate-300" };

/** Files the client sent on WhatsApp — pick one to attach to a checklist item. */
function WhatsAppPicker({ item, taxClient, onClose, onDone }: { item: ChecklistItem; taxClient: string; onClose: () => void; onDone: () => void }) {
  const { data, error, isLoading } = useApi<WhatsAppFile[]>(`${M.STAFF}.client_whatsapp_files`, { tax_client: taxClient });
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<unknown>(null);
  return (
    <Dialog open onClose={onClose} title={`Attach from WhatsApp — ${item.document_type}`} size="lg">
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">Files this client sent to the firm's WhatsApp, newest first. Only PDF, JPG and PNG can be attached.</p>
        <InlineError error={err || error} />
        {isLoading ? <Loading /> : !data?.length ? (
          <div className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
            <MessageCircle className="mx-auto mb-2 h-6 w-6 text-emerald-500" />
            No files from this client on WhatsApp yet. Ask them to send a photo or PDF to the firm's number.
          </div>
        ) : (
          <ul className="max-h-[55vh] space-y-2 overflow-y-auto">
            {data.map((f) => (
              <li key={f.message} className="flex items-center gap-3 rounded-xl border bg-background/60 px-3 py-2.5">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                  {(f.mime_type ?? f.file_name).includes("pdf") ? <FileText className="h-5 w-5" /> : <ImageIcon className="h-5 w-5" />}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{f.file_name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{f.ago}{f.size ? ` · ${Math.max(1, Math.round(f.size / 1024))} KB` : ""}{f.caption ? ` · “${f.caption}”` : ""}</span>
                  {f.used_for && <span className="mt-0.5 inline-block rounded bg-muted px-1.5 text-[11px] text-muted-foreground">already attached to {f.used_for}</span>}
                </span>
                <Button size="sm" disabled={!f.supported} loading={busy === f.message} title={f.supported ? undefined : "Only PDF, JPG or PNG"}
                  onClick={async () => {
                    setBusy(f.message);
                    setErr(null);
                    try { await staff.attachFromWhatsapp(item.name, f.message); onDone(); onClose(); } catch (e) { setErr(e); } finally { setBusy(null); }
                  }}>Attach</Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}

function DocumentsStep({ name, taxClient, clientName, items, onChange }: { name: string; taxClient: string; clientName: string; items: ChecklistItem[]; onChange: () => void }) {
  const { hasRole } = useAuth();
  const canVerify = hasRole(...VERIFY_ROLES);
  const [rejecting, setRejecting] = useState<ChecklistItem | null>(null);
  const [picking, setPicking] = useState<ChecklistItem | null>(null);
  const [via, setVia] = useState("WhatsApp");
  const [err, setErr] = useState<unknown>(null);
  return (
    <Section title="Documents" hint={canVerify ? "Verify each upload against the return. Rejections go back to the client with your reason."
      : "Attach what the client sent you; a consultant or reviewer verifies it."}>
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-3 py-2.5 text-sm">
        <MessageCircle className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
        <p className="min-w-0 flex-1">{clientName} sent documents on WhatsApp or by hand? Use <b>From WhatsApp</b>, or upload and say how you got it.</p>
        <label className="flex items-center gap-2 text-xs font-medium text-muted-foreground">Uploads received via
          <select className="field h-8 w-auto py-0 text-sm" value={via} onChange={(e) => setVia(e.target.value)}>
            {RECEIVED_VIA.map((v) => <option key={v}>{v}</option>)}
          </select>
        </label>
      </div>
      <InlineError error={err} />
      <ul className="divide-y rounded-lg border">
        {items.map((d) => (
          <li key={d.name} className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-sm">
              <span className="font-medium">{d.document_type}</span> <span className="text-xs text-muted-foreground">{d.is_required ? "required" : "optional"}</span>
              {d.has_file && (d.received_via || d.is_client_upload) ? <span className={cn("ms-2 rounded-full px-2 py-0.5 text-[11px] font-semibold", VIA_TONE[d.received_via || "Portal"])}>
                {d.received_via === "Portal" || (!d.received_via && d.is_client_upload) ? "client uploaded" : `via ${d.received_via}`}</span> : null}
              {d.rejection_reason && <p className="text-xs text-destructive">{d.rejection_reason}</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <StateBadge state={d.status} />
              {d.has_file && <a className="rounded-md p-1.5 text-muted-foreground hover:bg-accent" aria-label="Download" target="_blank" rel="noopener"
                href={downloadUrl("Tax Document", d.name, "file", true)}><Download className="h-4 w-4" /></a>}
              {d.status === "Pending" && canVerify && <>
                <Button size="sm" variant="success" onClick={() => staff.verifyDocument(d.name, "Verified").then(onChange).catch(setErr)}><FileCheck2 className="h-4 w-4" /> Verify</Button>
                <Button size="sm" variant="outline" onClick={() => setRejecting(d)}><X className="h-4 w-4" /> Reject</Button>
              </>}
              {d.status !== "Verified" && <>
                <Button size="sm" variant="outline" onClick={() => setPicking(d)}><MessageCircle className="h-4 w-4 text-emerald-600" /> From WhatsApp</Button>
                <FileUpload label="Upload for client" camera={false} onUpload={(b, n) => staff.uploadDocument(d.name, b, n, via)} onDone={onChange} />
              </>}
            </div>
          </li>
        ))}
        {!items.length && <li className="px-3 py-6 text-center text-sm text-muted-foreground">No checklist items — check the questionnaire.</li>}
      </ul>
      {picking && <WhatsAppPicker item={picking} taxClient={taxClient} onClose={() => setPicking(null)} onDone={onChange} />}
      {rejecting && <RejectDialog title={`Reject ${rejecting.document_type}`} onClose={() => setRejecting(null)}
        onReject={(reason) => staff.verifyDocument(rejecting.name, "Rejected", reason).then(onChange)} />}
      <p className="text-xs text-muted-foreground">Return {name}</p>
    </Section>
  );
}

function CalculationStep({ doc, ov, dirty, save, onDone }: { doc: Doc; ov: any; dirty: boolean; save: () => Promise<void>; onDone: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [result, setResult] = useState<Record<string, any> | null>(null);
  const rows: [string, number][] = [["Total income", doc.total_income], ["Deductions", doc.total_deductions], ["Taxable income", doc.taxable_income],
    ["Tax credits", doc.total_tax_credits], ["Tax liability", doc.tax_liability], ["Tax withheld", doc.total_tax_withheld],
    ["Advance tax", doc.total_advance_tax], ["Net payable", doc.net_tax_payable], ["Refund due", doc.refund_due]];
  return (
    <Section title="Calculation summary">
      <div className="flex flex-wrap items-center gap-3">
        <Button loading={busy} onClick={async () => {
          setBusy(true);
          setErr(null);
          try { if (dirty) await save(); setResult(await staff.calculate(doc.name)); await onDone(); } catch (e) { setErr(e); } finally { setBusy(false); }
        }}><Calculator className="h-4 w-4" /> Calculate tax</Button>
        {ov?.calculation_current ? <span className="flex items-center gap-1 text-sm text-success"><Check className="h-4 w-4" /> Current (v{doc.calculation_version})</span>
          : <span className="text-sm text-amber-700 dark:text-amber-300">Figures changed since the last calculation</span>}
      </div>
      <InlineError error={err} />
      {(result?.rules_are_demo || ov?.calculations?.[0]?.rules_are_demo) ? (
        <p className="flex items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
          <AlertTriangle className="h-4 w-4 text-amber-600" /> Slabs are DEMO values (not validated against the Finance Act). Verify before filing.</p>
      ) : null}
      <dl className="divide-y rounded-lg border text-sm">
        {rows.map(([k, v]) => <div key={k} className="flex justify-between px-3 py-2"><dt>{k}</dt><dd className="font-medium tabular-nums">{money(v)}</dd></div>)}
      </dl>
      {ov?.calculations?.length > 0 && (
        <details className="text-sm"><summary className="cursor-pointer text-muted-foreground">Calculation history ({ov.calculations.length})</summary>
          <ul className="mt-2 space-y-1">{ov.calculations.map((c: any) => (
            <li key={c.name} className="flex justify-between"><span>v{c.calculation_version} · {new Date(c.calculated_on).toLocaleString("en-GB")} · {c.calculated_by}</span>
              <span className="tabular-nums">{money(c.tax_liability)}</span></li>))}</ul>
        </details>
      )}
    </Section>
  );
}

const NEEDS_COMMENT = ["Request Changes", "Report Filing Error", "Reopen for Review"];

function WorkflowStep({ doc, ov, onDone }: { doc: Doc; ov: any; onDone: () => Promise<void> }) {
  const { hasRole } = useAuth();
  const [action, setAction] = useState<string | null>(null);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [note, setNote] = useState("");
  const [visible, setVisible] = useState(false);
  async function run(a: string, c?: string) {
    setBusy(true);
    setErr(null);
    try {
      if (a === "Report Filing Error" && c) await apiCall("frappe.client.set_value", { doctype: "Tax Return", name: doc.name, fieldname: "filing_error_notes", value: c });
      await staff.transition(doc.name, a, c);
      setAction(null);
      setComment("");
      await onDone();
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  }
  const transitions: { action: string; next_state: string }[] = ov?.transitions ?? [];
  return (
    <div className="space-y-5">
      <Section title="Next steps" hint="Only the actions your role may take from this state are shown.">
        <InlineError error={err} />
        {transitions.length ? (
          <div className="flex flex-wrap gap-2">
            {transitions.map((t) => (
              <Button key={`${doc.workflow_state}|${t.action}|${t.next_state}`} variant={/Request|Error|Question/.test(t.action) ? "outline" : "primary"} loading={busy && action === t.action}
                onClick={() => (NEEDS_COMMENT.includes(t.action) ? setAction(t.action) : (setAction(t.action), void run(t.action)))}>
                {t.action} <span className="text-xs opacity-75">→ {t.next_state}</span>
              </Button>
            ))}
          </div>
        ) : <p className="text-sm text-muted-foreground">Nothing for you to do in “{doc.workflow_state}”.</p>}
        {doc.workflow_state === "Awaiting Client Confirmation" && (
          <ClientConfirmation doc={doc} canRecord={hasRole(...ON_BEHALF_ROLES)} onDone={onDone} />
        )}
      </Section>

      {["Pending Review", "Under Review"].includes(doc.workflow_state) && hasRole("Tax Reviewer", "Tax Admin", "System Manager") && (
        <ReviewPanel doc={doc} review={ov?.review} onDone={onDone} />
      )}
      {["Submitted to FBR", "Filing Error"].includes(doc.workflow_state) && hasRole("Filing Officer", "Tax Admin", "System Manager") && (
        <FilingPanel doc={doc} onDone={onDone} />
      )}

      <Section title="Comments">
        <ul className="space-y-2">
          {(ov?.comments ?? []).map((c: any) => (
            <li key={c.name} className={cn("rounded-lg px-3 py-2 text-sm", c.from_client ? "bg-primary/10" : "bg-muted")}>
              <p className="whitespace-pre-wrap">{c.comment}</p>
              <p className="mt-1 text-[11px] text-muted-foreground">{c.from_client ? "Client" : c.user} · {c.stage} · {new Date(c.creation).toLocaleString("en-GB")}
                {c.visible_to_client ? " · visible to client" : ""}</p>
            </li>
          ))}
        </ul>
        <TextArea aria-label="Add comment" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note…" />
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} /> Visible to client</label>
          <Button size="sm" disabled={!note.trim()} onClick={() => staff.addComment(doc.name, note.trim(), visible ? 1 : 0).then(() => { setNote(""); void onDone(); }).catch(setErr)}>Add comment</Button>
        </div>
      </Section>

      {ov?.audit?.length > 0 && (
        <Section title="History">
          <ul className="space-y-1 text-xs">{ov.audit.map((a: any, i: number) => (
            <li key={i} className="flex flex-wrap gap-x-2"><span className="text-muted-foreground">{new Date(a.timestamp).toLocaleString("en-GB")}</span>
              <span>{a.event_type}</span>{a.from_state && <span>{a.from_state} → {a.to_state}</span>}<span className="text-muted-foreground">{a.user}</span></li>))}</ul>
        </Section>
      )}

      <Dialog open={!!action && NEEDS_COMMENT.includes(action)} onClose={() => setAction(null)} title={action ?? ""}
        footer={<><Button variant="ghost" onClick={() => setAction(null)}>Cancel</Button>
          <Button loading={busy} disabled={!comment.trim()} onClick={() => action && void run(action, comment.trim())}>{action}</Button></>}>
        <TextArea aria-label="Comment" value={comment} onChange={(e) => setComment(e.target.value)}
          placeholder={action === "Report Filing Error" ? "What went wrong on IRIS?" : action === "Reopen for Review" ? "Why is the reviewed return being reopened?" : "What needs to change?"} />
        <InlineError error={err} />
      </Dialog>
    </div>
  );
}

const RESULTS = ["", "Pass", "Fail", "N/A"];

function ReviewPanel({ doc, review, onDone }: { doc: Doc; review: any; onDone: () => Promise<void> }) {
  const [items, setItems] = useState<{ check_item: string; result: string; remarks?: string }[]>(review?.checklist ?? []);
  const [verified, setVerified] = useState<boolean>(!!review?.calculation_verified);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  useEffect(() => { setItems(review?.checklist ?? []); setVerified(!!review?.calculation_verified); }, [review]);
  if (!review) {
    return (
      <Section title="Review checklist">
        <Button onClick={() => staff.startReview(doc.name).then(onDone).catch(setErr)}>Open review checklist</Button>
        <InlineError error={err} />
      </Section>
    );
  }
  return (
    <Section title={`Review checklist · ${review.decision || "open"}`}>
      <ul className="divide-y rounded-lg border">
        {items.map((it, i) => (
          <li key={it.check_item} className="flex flex-col gap-2 px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-sm">{it.check_item}</span>
            <div className="flex gap-1">{RESULTS.slice(1).map((r) => (
              <button key={r} type="button" aria-pressed={it.result === r} onClick={() => setItems(items.map((x, j) => (j === i ? { ...x, result: r } : x)))}
                className={cn("rounded-md border px-3 py-1 text-xs font-medium", it.result === r
                  ? r === "Fail" ? "border-destructive bg-destructive text-destructive-foreground" : "border-primary bg-primary text-primary-foreground" : "bg-card")}>{r}</button>
            ))}</div>
          </li>
        ))}
      </ul>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={verified} onChange={(e) => setVerified(e.target.checked)} /> I checked the calculation against the slab setting</label>
      <InlineError error={err} />
      <Button variant="outline" loading={busy} onClick={async () => {
        setBusy(true);
        try { await staff.saveReview(review.name, items, verified ? 1 : 0); await onDone(); } catch (e) { setErr(e); } finally { setBusy(false); }
      }}>Save review</Button>
    </Section>
  );
}

function FilingPanel({ doc, onDone }: { doc: Doc; onDone: () => Promise<void> }) {
  const [ack, setAck] = useState(doc.iris_acknowledgment_no ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  return (
    <Section title="IRIS acknowledgment" hint="Never mark a return filed without the IRIS acknowledgment and the FBR receipt.">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="IRIS acknowledgment no." required>{(id) => <TextInput id={id} value={ack} onChange={(e) => setAck(e.target.value)} />}</Field>
        <Field label="FBR receipt (PDF / image)" required hint={doc.fbr_receipt ? "A receipt is attached — upload again to replace it" : undefined}>{(id) => (
          <input id={id} type="file" accept="application/pdf,image/png,image/jpeg" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-sm" />)}</Field>
      </div>
      <InlineError error={err} />
      <Button loading={busy} disabled={!ack.trim() || (!file && !doc.fbr_receipt)} onClick={async () => {
        setBusy(true);
        setErr(null);
        try {
          if (file) await staff.uploadReceipt(doc.name, file, ack.trim());
          else await apiCall("frappe.client.set_value", { doctype: "Tax Return", name: doc.name, fieldname: "iris_acknowledgment_no", value: ack.trim() });
          await onDone();
        } catch (e) { setErr(humanizeError(e)); } finally { setBusy(false); }
      }}>Save evidence</Button>
      <p className="text-xs text-muted-foreground">Then use “Record Acknowledgment” above.</p>
    </Section>
  );
}

const CONFIRM_METHODS = ["Phone call", "WhatsApp", "In person", "Email", "Signed letter"];

/** Awaiting the client: either they confirm in the portal, or staff record the approval they gave by phone, WhatsApp … */
function ClientConfirmation({ doc, canRecord, onDone }: { doc: Doc; canRecord: boolean; onDone: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState(CONFIRM_METHODS[0]);
  const [note, setNote] = useState("");
  const [proof, setProof] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  if (doc.client_confirmed) {
    const behalf = doc.client_confirmed_via === "On behalf";
    return (
      <div className="flex items-start gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-3 py-2.5 text-sm">
        <UserCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
        <div className="min-w-0">
          <p className="font-medium text-emerald-700 dark:text-emerald-400">Client confirmed on {new Date(doc.client_confirmed_on).toLocaleString("en-GB")}</p>
          <p className="text-muted-foreground">{behalf
            ? `Recorded for the client by ${doc.client_confirmed_by} · ${doc.client_confirmation_method}${doc.client_confirmation_note ? ` — “${doc.client_confirmation_note}”` : ""}`
            : "In the client portal."}</p>
          {behalf && doc.client_confirmation_proof && <a href={doc.client_confirmation_proof} target="_blank" rel="noreferrer" className="text-xs font-semibold text-primary hover:underline">View proof</a>}
          {behalf && <p className="mt-1 text-xs text-muted-foreground">Whoever recorded it cannot also approve the return.</p>}
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-pink-500/30 bg-pink-500/5 px-3 py-2.5 text-sm">
      <PhoneCall className="h-4 w-4 shrink-0 text-pink-600 dark:text-pink-400" />
      <p className="min-w-0 flex-1">Waiting for the client to confirm in the portal{canRecord ? " — or record the approval they gave you." : "."}</p>
      {canRecord && <Button size="sm" variant="outline" onClick={() => setOpen(true)}>Record client approval</Button>}
      <Dialog open={open} onClose={() => setOpen(false)} title="Record the client's approval"
        footer={<>
          <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          <Button loading={busy} disabled={note.trim().length < 10} onClick={async () => {
            setBusy(true);
            setErr(null);
            try { await staff.confirmForClient(doc.name, method, note.trim(), proof); setOpen(false); await onDone(); }
            catch (e) { setErr(e); } finally { setBusy(false); }
          }}>Record approval</Button>
        </>}>
        <div className="space-y-4">
          <p className="rounded-lg bg-muted/60 p-3 text-sm text-muted-foreground">
            Only record this after the client has seen the summary — net tax {money(doc.net_tax_payable || 0)}{doc.refund_due ? `, refund ${money(doc.refund_due)}` : ""} — and clearly agreed.
            Your name, the method and your note go into the audit trail.
          </p>
          <Field label="How did the client approve?" required>{(id) => (
            <SelectInput id={id} value={method} onChange={(e) => setMethod(e.target.value)}>
              {CONFIRM_METHODS.map((m) => <option key={m}>{m}</option>)}
            </SelectInput>)}</Field>
          <Field label="Note" required hint="Who you spoke to, when, and what they agreed to (at least 10 characters).">{(id) => (
            <TextArea id={id} rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Called Mr Ahmed 0300… at 4 pm, read out the summary, he agreed to file." />)}</Field>
          <Field label="Proof (optional)" hint="Screenshot of the WhatsApp message, signed letter … PDF, JPG or PNG.">{(id) => (
            <input id={id} type="file" accept="application/pdf,image/png,image/jpeg" onChange={(e) => setProof(e.target.files?.[0] ?? null)} className="text-sm" />)}</Field>
          <InlineError error={err} />
        </div>
      </Dialog>
    </div>
  );
}

/** The client's yes/no answers: decide the document checklist and which sections "What the client told us" shows.
 * The preparer edits them with the return (autosave); other team members answer for the client and save explicitly. */
function QuestionnaireCard({ doc, editable, canEnter, change, answers, setAnswers, rebuild, onDone }: {
  doc: Doc; editable: boolean; canEnter: boolean; change: (p: Partial<Doc>) => void; answers: Record<string, number>;
  setAnswers: (a: Record<string, number>) => void; rebuild: () => Promise<void>; onDone: () => Promise<void>;
}) {
  const onBehalf = !editable && canEnter;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const value = (k: string) => (onBehalf ? !!answers[k] : !!doc[k]);
  const dirty = onBehalf && QUESTIONS.some(([k]) => (answers[k] ? 1 : 0) !== (doc[k] ? 1 : 0));
  return (
    <Section title="Questionnaire" hint="Answers decide the document checklist; each Yes opens its section in “What the client told us” below.">
      <div className="grid gap-2 sm:grid-cols-2">
        {QUESTIONS.map(([key, q]) => (
          <label key={key} className={cn("flex items-center gap-3 rounded-lg border px-3 py-2.5 text-sm transition-colors",
            value(key) ? "border-primary/60 bg-primary/10 font-medium text-foreground" : "text-muted-foreground",
            editable || onBehalf ? "cursor-pointer hover:border-primary/40" : "cursor-default")}>
            <input type="checkbox" disabled={!editable && !onBehalf} checked={value(key)}
              onChange={(e) => (onBehalf ? setAnswers({ ...answers, [key]: e.target.checked ? 1 : 0 }) : change({ [key]: e.target.checked ? 1 : 0 }))} />
            <span className="flex-1">{q}</span>
            <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-bold", value(key) ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>{value(key) ? "Yes" : "No"}</span>
          </label>
        ))}
      </div>
      <InlineError error={err} />
      {editable && <Button size="sm" variant="outline" onClick={() => void rebuild()}>Save & rebuild checklist</Button>}
      {onBehalf && (
        <Button size="sm" variant="outline" disabled={!dirty} loading={busy} onClick={async () => {
          setBusy(true);
          setErr(null);
          try { await staff.saveAnswersForClient(doc.name, answers); await onDone(); } catch (e) { setErr(e); } finally { setBusy(false); }
        }}>Save answers for client</Button>
      )}
    </Section>
  );
}

/** A return's saved yes/no answers as 1/0. */
function answersOf(doc: Doc): Record<string, number> {
  return Object.fromEntries(QUESTIONS.map(([k]) => [k, doc[k] ? 1 : 0]));
}

/** Every team role may act for a client; the server applies record scope. */
const ON_BEHALF_ROLES = ["System Manager", "Tax Admin", "Tax Consultant", "Tax Reviewer", "Tax Approver", "Filing Officer", "Field Officer", "Data Entry Officer"];
const PREPARATION_STATES = ["Documents Pending", "Draft", "Changes Required"];
/** The team may change client data until the return is submitted to FBR (later changes are flagged to the consultant). */
const DETAILS_STATES = [...PREPARATION_STATES, "Pending Review", "Under Review", "Reviewed", "Awaiting Client Confirmation", "Approved"];

/** What the client typed in "My details" (or staff entered for them), with one click to copy it into the schedules. */
function ClientDetailsPanel({ doc, editable, canEnter, questions, beforeSave, onDone }: {
  doc: Doc; editable: boolean; canEnter: boolean; questions: Record<string, number>; beforeSave: () => Promise<void>; onDone: () => Promise<void>;
}) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [done, setDone] = useState<number | null>(null);
  const d = (typeof doc.client_details === "string" ? JSON.parse(doc.client_details || "{}") : doc.client_details) || {};
  const sections = Object.entries(d).filter(([, v]) => Array.isArray(v) && (v as unknown[]).length) as [string, Record<string, unknown>[]][];
  const extras = (["cash_in_hand", "household_expenses_monthly", "notes"] as const).filter((k) => d[k]);
  return (
    <Section title="What the client told us" hint={doc.client_details_updated_on
      ? `${doc.client_details_entered_by ? `Entered for the client by ${doc.client_details_entered_by}` : "Entered by the client in the portal"} · last change ${new Date(doc.client_details_updated_on).toLocaleString("en-GB")}${doc.client_details_imported_on ? ` · copied ${new Date(doc.client_details_imported_on).toLocaleString("en-GB")}` : ""}`
      : canEnter ? "Fill in a section for each Yes in the questionnaire — what the client typed in “My details”, or told you by phone, WhatsApp or in person." : "The client has not entered anything yet — they can use “My details” in the portal."}>
      {canEnter ? (
        <>
          <div className="flex items-start gap-2 rounded-xl border border-sky-500/30 bg-sky-500/5 px-3 py-2.5 text-sm">
            <UserPen className="mt-0.5 h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
            <p className="min-w-0 flex-1">Your name is recorded with what you enter; nothing changes the return until it is copied in.
              {!PREPARATION_STATES.includes(doc.workflow_state) && <span className="block text-xs text-muted-foreground">The return is “{doc.workflow_state}” — a change now is flagged to the consultant to check.</span>}</p>
          </div>
          <MyDetails key={`${doc.name}:${doc.client_details_updated_on ?? ""}`} onBehalf embedded onlyYes beforeSave={beforeSave}
            onSaved={() => void onDone()} onExit={() => navigate("/staff/returns")} detail={{ name: doc.name, client_details: d, can_edit_answers: true, questions }} />
        </>
      ) : null}
      {sections.length || extras.length ? (
        <>
          {!canEnter && <div className="grid gap-3 sm:grid-cols-2">
            {sections.map(([key, rows]) => (
              <div key={key} className="rounded-md border p-3 text-sm">
                <p className="mb-1 font-semibold capitalize">{key.replace(/_/g, " ")}</p>
                {rows.map((r, i) => (
                  <p key={i} className="text-muted-foreground">{Object.entries(r).filter(([, v]) => v).map(([k, v]) =>
                    typeof v === "number" ? `${k.replace(/_/g, " ")} ${money(v)}` : String(v)).join(" · ")}</p>
                ))}
              </div>
            ))}
            {extras.map((k) => (
              <div key={k} className="rounded-md border p-3 text-sm"><p className="font-semibold capitalize">{k.replace(/_/g, " ")}</p>
                <p className="whitespace-pre-wrap text-muted-foreground">{typeof d[k] === "number" ? money(d[k]) : String(d[k])}</p></div>
            ))}
          </div>}
          <InlineError error={err} />
          {editable && (
            <div className="flex flex-wrap items-center gap-3">
              <Button loading={busy} onClick={async () => {
                setBusy(true);
                setErr(null);
                try { setDone((await apiCall<{ rows: number }>(`${M.STAFF}.import_client_details`, { tax_return: doc.name })).rows); await onDone(); }
                catch (e) { setErr(e); } finally { setBusy(false); }
              }}>Copy into return</Button>
              <span className="text-xs text-muted-foreground">Adds rows marked “(from client)” to income, tax deducted and wealth; copying again replaces them. Check bank-profit rates afterwards.</span>
              {done !== null && <span className="text-sm text-success">{done} rows added</span>}
            </div>
          )}
        </>
      ) : null}
    </Section>
  );
}
