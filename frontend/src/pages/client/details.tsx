/**
 * "My tax details": the client describes their year in everyday words. Sections follow their questionnaire answers;
 * every field has an example. Nothing here changes the return until the consultant reviews and copies it in.
 */
import { AlertTriangle, Banknote, Briefcase, Building2, Car, CheckCircle2, Home, Landmark, Plus, Trash2, Wallet } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { InlineError } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { M, staff, type ReturnDetail } from "@/lib/api";
import { money } from "@/lib/format";
import { apiCall } from "@/services/frappe";

type Row = Record<string, string | number>;
type Details = Record<string, Row[] | string | number>;

interface FieldDef { key: string; label: string; money?: boolean; placeholder?: string }
interface SectionDef { key: string; title: string; help: string; icon: typeof Briefcase; when?: string[]; fields: FieldDef[]; add: string }

export const SECTIONS: SectionDef[] = [
  { key: "salary", title: "Salary", icon: Briefcase, when: ["has_salary"], add: "Add another employer",
    help: "Your salary certificate shows these. Enter the total for July to June.",
    fields: [{ key: "employer", label: "Employer", placeholder: "e.g. ABC Textiles Ltd" },
      { key: "annual_salary", label: "Total salary for the year (Rs)", money: true, placeholder: "e.g. 1800000" },
      { key: "tax_deducted", label: "Tax deducted by employer (Rs)", money: true, placeholder: "e.g. 45000" }] },
  { key: "business", title: "Business", icon: Building2, when: ["has_business"], add: "Add another business",
    help: "A rough total is fine — your consultant checks it against your records.",
    fields: [{ key: "name", label: "Business name", placeholder: "e.g. Malik Traders" },
      { key: "annual_sales", label: "Sales / receipts for the year (Rs)", money: true },
      { key: "annual_expenses", label: "Business expenses for the year (Rs)", money: true }] },
  { key: "rent", title: "Rent you receive", icon: Home, when: ["has_property_income"], add: "Add another property",
    help: "Only property you rent out to someone else.",
    fields: [{ key: "property", label: "Property", placeholder: "e.g. House 12, Model Town" },
      { key: "annual_rent", label: "Rent received in the year (Rs)", money: true },
      { key: "tax_deducted", label: "Tax deducted by tenant, if any (Rs)", money: true }] },
  { key: "bank", title: "Bank accounts", icon: Landmark, add: "Add another account",
    help: "Every account in your name. The bank's yearly statement / profit certificate shows these.",
    fields: [{ key: "bank", label: "Bank", placeholder: "e.g. Meezan Bank" },
      { key: "balance_30_june", label: "Balance on 30 June (Rs)", money: true },
      { key: "profit", label: "Profit earned in the year (Rs)", money: true },
      { key: "tax_deducted", label: "Tax deducted on profit (Rs)", money: true }] },
  { key: "property", title: "Property you own", icon: Home, when: ["owns_property"], add: "Add another property",
    help: "Houses, flats, plots, shops. Use the price you paid (not today's value).",
    fields: [{ key: "description", label: "What is it", placeholder: "e.g. 5 marla house" },
      { key: "city", label: "City", placeholder: "e.g. Faisalabad" }, { key: "purchase_year", label: "Year bought", placeholder: "e.g. 2019" },
      { key: "value", label: "Price paid (Rs)", money: true }] },
  { key: "vehicles", title: "Vehicles", icon: Car, when: ["owns_vehicle"], add: "Add another vehicle",
    help: "Cars and motorcycles in your name.",
    fields: [{ key: "make_model", label: "Make and model", placeholder: "e.g. Toyota Corolla 2021" },
      { key: "registration_no", label: "Registration no.", placeholder: "e.g. FDA-123" },
      { key: "value", label: "Price paid (Rs)", money: true }, { key: "tax_paid_on_registration", label: "Tax paid at registration (Rs)", money: true }] },
  { key: "other_income", title: "Other income", icon: Banknote, when: ["has_other_income", "has_foreign_income", "has_capital_gains"],
    add: "Add other income", help: "Anything else: freelancing, foreign income, sale of shares or property…",
    fields: [{ key: "description", label: "What was it", placeholder: "e.g. Freelance design work" }, { key: "amount", label: "Amount (Rs)", money: true }] },
  { key: "loans", title: "Loans you owe", icon: Wallet, add: "Add a loan", help: "Bank loans, car financing, money borrowed from relatives.",
    fields: [{ key: "lender", label: "From whom", placeholder: "e.g. HBL car loan" }, { key: "amount", label: "Amount still owed on 30 June (Rs)", money: true }] },
];

/** The questionnaire answer behind a section, shown as "Yes: …" on its card. */
const ANSWER_LABEL: Record<string, string> = {
  has_salary: "salary income", has_business: "business income", has_property_income: "rent from property",
  has_capital_gains: "capital gains", has_profit_on_debt: "bank profit", has_foreign_income: "income from abroad",
  has_other_income: "other income", owns_property: "owns property", owns_vehicle: "owns a vehicle",
};

/** In `onlyYes` mode (staff "What the client told us") a section shows only when an answer opened it: these sections,
 * always asked in the client portal, are tied to an answer there. Sections with no answer at all (loans) show only
 * when they already hold entries. */
const ONLY_YES_WHEN: Record<string, string[]> = { bank: ["has_profit_on_debt"] };

function opener(s: SectionDef, onlyYes: boolean): string[] | undefined {
  return s.when ?? (onlyYes ? ONLY_YES_WHEN[s.key] : undefined);
}

/** Sections the answers open. Portal: sections without a question are always asked. */
export function visibleSections(questions: Record<string, number | boolean | undefined>, onlyYes = false): SectionDef[] {
  return SECTIONS.filter((s) => {
    const when = opener(s, onlyYes);
    return when ? when.some((q) => questions[q]) : !onlyYes;
  });
}

function Card({ icon: Icon, title, help, because, children }: { icon: typeof Briefcase; title: string; help: string; because?: string; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <section className="form-card">
      <div className="form-card-head"><Icon className="h-4 w-4 text-primary" /> {t(title)}
        {because && <span className="ms-auto rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-semibold text-primary">{t("Yes")}: {t(because)}</span>}</div>
      <div className="form-card-body space-y-3">
        <p className="text-sm text-muted-foreground">{t(help)}</p>
        {children}
      </div>
    </section>
  );
}

/** Also used by staff (`onBehalf`) to enter the details for a client who told them by phone or in person.
 * Sections follow `detail.questions` live: a "Yes" opens its section with an empty row ready to fill, a "No" hides it
 * (its rows are dropped on save). `embedded` drops the sticky save bar for use inside another page; `beforeSave` runs
 * first (staff: save questionnaire answers not saved yet, so the details and answers stay in step). */
export function MyDetails({ detail, onSaved, onBehalf = false, embedded = false, onlyYes = false, beforeSave, onExit }: {
  detail: Pick<ReturnDetail, "name" | "client_details" | "can_edit_answers" | "questions">; onSaved: () => void; onBehalf?: boolean;
  embedded?: boolean; onlyYes?: boolean; beforeSave?: () => Promise<void>;
  /** When given, a "Save & exit" button saves and then calls it (only if the save worked). */
  onExit?: () => void;
}) {
  const { t } = useTranslation();
  const [d, setD] = useState<Details>(() => ({ ...(detail.client_details ?? {}) }));
  const [busy, setBusy] = useState<"" | "save" | "exit">("");
  const [err, setErr] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);
  const editable = detail.can_edit_answers;
  const rows = (k: string) => (Array.isArray(d[k]) ? (d[k] as Row[]) : []);
  const filled = (r: Row) => Object.values(r).some((v) => String(v ?? "").trim() !== "");
  const opened = visibleSections(detail.questions, onlyYes);
  // a section no answer controls (loans) still shows when it holds entries, so nothing is hidden and lost
  const visible = SECTIONS.filter((s) => opened.includes(s) || (!opener(s, onlyYes) && rows(s.key).some(filled)));
  /** Sections a "No" answer hides that still hold entries: they are removed when saving. */
  const dropped = SECTIONS.filter((s) => !visible.includes(s) && opener(s, onlyYes) && rows(s.key).some(filled));
  const showHousehold = !onlyYes || !!(d.cash_in_hand || d.household_expenses_monthly || d.notes);
  const setRows = (k: string, r: Row[]) => { setD({ ...d, [k]: r }); setSaved(false); };

  async function save(exit = false) {
    setBusy(exit ? "exit" : "save");
    setErr(null);
    try {
      if (beforeSave) await beforeSave();
      const payload: Details = { ...d };
      for (const s of SECTIONS) payload[s.key] = visible.includes(s) ? rows(s.key).filter(filled) : dropped.includes(s) ? [] : rows(s.key);
      setD((onBehalf ? await staff.saveClientDetails(detail.name, payload) : await apiCall<Details>(`${M.PORTAL}.save_details`, { tax_return: detail.name, details: payload })) as Details);
      setSaved(true);
      onSaved();
      if (exit) onExit?.();
    } catch (e) {
      setErr(e);
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="space-y-4">
      {embedded ? null : onBehalf ? (
        <div className="rounded-lg border border-sky-500/30 bg-sky-500/5 p-4 text-sm">
          <p className="font-medium">Entering on the client's behalf</p>
          <p className="mt-1 text-muted-foreground">Type what the client told you by phone, WhatsApp or in person. Your name is recorded with the entry; nothing changes the return until it is copied in.</p>
        </div>
      ) : (
        <div className="rounded-lg border border-primary/30 bg-primary/5 p-4 text-sm">
          <p className="font-medium">{t("Tell us about your year in your own words.")}</p>
          <p className="mt-1 text-muted-foreground">{t("Approximate figures are fine — your consultant checks everything against your documents before anything is filed.")}</p>
        </div>
      )}
      {dropped.length > 0 && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <p>{t("These sections have entries but their questionnaire answer is now No, so they are hidden and will be removed when you save:")}{" "}
            <strong>{dropped.map((s) => t(s.title)).join(", ")}</strong>. {t("Answer Yes again to keep them.")}</p>
        </div>
      )}
      {visible.map((sec) => {
        const saved = rows(sec.key);
        // a section the answers just opened starts with one empty row, so the fields are there to fill
        const list = saved.length || !editable ? saved : [{} as Row];
        const because = opener(sec, onlyYes)?.filter((q) => detail.questions[q]).map((q) => ANSWER_LABEL[q] ?? q).join(", ");
        return (
          <Card key={sec.key} icon={sec.icon} title={sec.title} help={sec.help} because={because}>
            {list.map((row, i) => (
              <div key={i} className="relative grid gap-3 rounded-lg border bg-muted/30 p-3 sm:grid-cols-2">
                {sec.fields.map((f) => (
                  <label key={f.key} className="block text-sm font-medium">
                    {t(f.label)}
                    <input className="field mt-1 h-11 sm:h-10" disabled={!editable} inputMode={f.money ? "numeric" : undefined}
                      placeholder={f.placeholder ? t(f.placeholder) : undefined} value={row[f.key] ?? ""}
                      onChange={(e) => setRows(sec.key, list.map((r, j) => (j === i ? { ...r, [f.key]: f.money ? e.target.value.replace(/[^\d.]/g, "") : e.target.value } : r)))} />
                    {f.money && Number(row[f.key]) > 0 && <span className="mt-0.5 block text-xs text-muted-foreground">{money(Number(row[f.key]))}</span>}
                  </label>
                ))}
                {editable && saved.length > 0 && (
                  <button type="button" onClick={() => setRows(sec.key, list.filter((_, j) => j !== i))} aria-label={t("Remove")}
                    className="absolute end-2 top-2 rounded-md p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive">
                    <Trash2 className="h-4 w-4" /></button>
                )}
              </div>
            ))}
            {editable && (
              <Button type="button" variant="outline" size="sm" onClick={() => setRows(sec.key, [...list, {}])}>
                <Plus className="h-4 w-4" /> {t(sec.add)}
              </Button>
            )}
          </Card>
        );
      })}
      {visible.length === 0 && onlyYes && (
        <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
          {t("Answer Yes in the questionnaire above and the matching sections appear here to fill in.")}</p>
      )}
      {showHousehold && <Card icon={Wallet} title="Cash and household" help="Cash you keep at home, and what your household spends in a normal month (rent, bills, school fees, groceries).">
        <div className="grid gap-3 sm:grid-cols-2">
          {([["cash_in_hand", "Cash at home on 30 June (Rs)"], ["household_expenses_monthly", "Household spending per month (Rs)"]] as const).map(([k, label]) => (
            <label key={k} className="block text-sm font-medium">{t(label)}
              <input className="field mt-1 h-11 sm:h-10" inputMode="numeric" disabled={!editable} value={(d[k] as string) ?? ""}
                onChange={(e) => { setD({ ...d, [k]: e.target.value.replace(/[^\d.]/g, "") }); setSaved(false); }} />
            </label>
          ))}
          <label className="block text-sm font-medium sm:col-span-2">{t("Anything else your consultant should know")}
            <textarea className="field mt-1 h-auto min-h-[80px] py-2" disabled={!editable} value={(d.notes as string) ?? ""}
              onChange={(e) => { setD({ ...d, notes: e.target.value }); setSaved(false); }} />
          </label>
        </div>
      </Card>}
      <InlineError error={err} />
      {editable ? (
        <div className={embedded ? "flex items-center gap-3" : "sticky bottom-20 z-10 flex items-center gap-3 rounded-lg border bg-background/95 p-3 shadow-lg backdrop-blur md:bottom-4"}>
          <Button size="lg" loading={busy === "save"} disabled={!!busy} onClick={() => void save()}>{onBehalf ? "Save for the client" : t("Save my details")}</Button>
          {onExit && <Button size="lg" variant="outline" loading={busy === "exit"} disabled={!!busy} onClick={() => void save(true)}>{t("Save & exit")}</Button>}
          {saved && <span className="flex items-center gap-1 text-sm text-success"><CheckCircle2 className="h-4 w-4" /> {onBehalf ? "Saved" : t("Saved — your consultant can see it")}</span>}
        </div>
      ) : <p className="text-sm text-muted-foreground">{t("Your return is in review. Message your consultant to change these details.")}</p>}
    </div>
  );
}
