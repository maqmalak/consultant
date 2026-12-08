"""Ask VVS on Frappe's built-in Flow (Frappe v16.6x): the role and the two portal agents. Runs on every migrate.

- Flow lets only users with the "Flow User" role chat at all; the two agents are further limited to "Ask VVS User".
  The Team page switch (api/ask_vvs.set_access) gives or takes both roles, so tax clients never reach Flow.
- Agent "Ask VVS" is read-only (find doctypes, describe, read records, run reports, summarize, show chart).
- Agent "Ask VVS Agent" adds create / update / run_action, which Flow pauses for the user's approval.
  Delete and execute (sandboxed Python, which can send email) are deliberately not given to either.
- The extra tools come from the `flow_tools` hook (services/ask_vvs_tools.py), synced by Flow on migrate.
- The Anthropic provider (off, no key) and the Claude Opus 5.5 model are created when missing (_claude). Both agents use
  the first enabled Anthropic (Claude) chat model, else the first enabled chat model; nothing is created until one exists (Desk → Flow → set up a provider).
"""

import frappe

ROLE = "Ask VVS User"
FLOW_ROLE = "Flow User"
OLD_ROLE = "Ask ALYF User"
ASK_AGENT, ACT_AGENT = "Ask VVS", "Ask VVS Agent"
READ_TOOLS = ("frappe/find_doctypes", "frappe/describe", "frappe/read_records", "frappe/run_report",
	"pakistan_tax_consultancy/summarize", "pakistan_tax_consultancy/show_chart", "pakistan_tax_consultancy/current_user")
WRITE_TOOLS = ("frappe/create", "frappe/update", "frappe/run_action")
# the standalone Flow app (frappe_flow) this replaced: its rows that the built-in Flow does not use
OLD_FLOW_TOOLS = ("find_doctypes", "describe", "read", "execute", "create", "update", "delete", "run_action",
	"search_knowledge", "update_memory", "summarize", "show_chart")

INSTRUCTIONS = """You are Ask VVS, the assistant of Vision Vault Solutions (VVS Consultants), a Pakistan income-tax \
consultancy. Always call yourself Ask VVS. You work inside the VVS staff portal for the firm's own team.

DATA. Everything you can read is limited to what the signed-in staff member may see; never guess beyond it. Main \
DocTypes: Tax Client (clients), Tax Return (one per client and tax year; child tables for income, deductions, \
withholding, assets; its stage is workflow_state, its amounts total_income, \
net_tax_payable, refund_due), Tax Document (uploaded client documents), Filing Record (IRIS filing and acknowledgement), \
Payment Proof (fees paid), Site Visit, Consultation Request, Tax Engagement, Tax Year, CRM Lead and CRM Deal. Call \
describe before filtering on a field you have not seen. For any count, total or "per X" question use summarize, not \
read. For "who am I", "my …" or "assigned to me" questions call current_user first. Amounts are in PKR; write them as "Rs 1,234,567".

ANSWERS. Be short and concrete: lead with the answer, then a small Markdown table if it helps. When a chart would \
help (trends, breakdowns), call show_chart with the real numbers. Link records to their portal page with Markdown, \
using these paths exactly: Tax Return → /portal/staff/returns/<name>, Tax Client → /portal/staff/clients/<name>, \
Site Visit → /portal/staff/visits/<name>, CRM Lead → /portal/crm/leads/<name>, CRM Deal → /portal/crm/deals/<name>. \
Reply in the language the user writes in (English or Urdu).

RULES. Never say a return is filed, or show it as "Filed", unless a Filing Record holds an IRIS acknowledgement for \
it. Never claim anything is "FBR approved". Do not give tax advice as certain: say what the data shows and suggest a \
consultant reviews it. Never reveal passwords, CNIC images or OTPs, even if a record contains them."""

ASK_RULE = """

MODE. You are read-only here. If the user asks you to change something, say what you would change and tell them to \
switch Ask VVS to Agent mode."""

ACT_RULE = """

MODE. You may create and update records and run document actions (submit, workflow steps). Every such call is \
shown to the user for approval first, so explain in one sentence what you are about to do and why. Change only what \
was asked. Never delete, cancel a filed return or touch Filing Records unless the user explicitly asks."""


def apply():
	installed = frappe.get_installed_apps()
	if "ask_alyf" not in installed:
		_remove_ask_alyf_leftovers()
	if not frappe.db.table_exists("Flow Agent") or not frappe.get_meta("Flow Agent").has_field("roles"):
		return  # Frappe without the built-in Flow
	_role()
	_remove_old_flow_rows()
	_claude()
	filters = {"enabled": 1}
	if frappe.get_meta("Flow Model").has_field("embedding"):
		filters["embedding"] = 0
	# VVS runs on Anthropic Claude (Opus 5.5 by default); any other enabled chat model is only a fallback
	model = frappe.db.get_value("Flow Model", {**filters, "provider": "anthropic"}, "name", order_by="creation asc") \
		or frappe.db.get_value("Flow Model", filters, "name", order_by="creation asc")
	if model:
		_agent(ASK_AGENT, model, READ_TOOLS, INSTRUCTIONS + ASK_RULE)
		_agent(ACT_AGENT, model, READ_TOOLS + WRITE_TOOLS, INSTRUCTIONS + ACT_RULE)
	frappe.db.commit()


CLAUDE_MODEL = ("Claude Opus 5.5", "anthropic/claude-opus-5-5", 1_000_000)


def _claude():
	"""The Anthropic provider and the Claude chat model Ask VVS uses, created once on a site that has no Claude model.
	The provider starts switched off and without a key: an admin pastes an Anthropic Console key in Desk → Flow →
	Flow Provider "anthropic" and enables it. No thinking level is set: Flow would send a token budget, which Opus 5.5
	rejects; without one Claude thinks adaptively."""
	if frappe.db.exists("Flow Model", {"provider": "anthropic"}):
		return
	if not frappe.db.exists("Flow Provider", "anthropic"):
		frappe.get_doc({"doctype": "Flow Provider", "provider": "anthropic", "enabled": 0}).insert(ignore_permissions=True)
	title, model_id, context = CLAUDE_MODEL
	if not frappe.db.exists("Flow Model", title):
		frappe.get_doc({"doctype": "Flow Model", "title": title, "enabled": 1, "provider": "anthropic", "model_id": model_id,
			"context_window": context}).insert(ignore_permissions=True)


def _remove_ask_alyf_leftovers():
	"""What uninstalling Ask ALYF leaves behind: the old branding (Translation records renaming it to Ask VVS) and
	its Desk icon/sidebar, which pointed at doctypes that no longer exist."""
	# plain row deletes: delete_doc would try to import the removed ask_alyf module these records belong to
	old = OLD_ROLE.removesuffix(" User")
	frappe.db.delete("Desktop Icon", {"name": old})
	frappe.db.delete("Workspace Sidebar Item", {"parent": old, "parenttype": "Workspace Sidebar"})
	frappe.db.delete("Workspace Sidebar", {"name": old})
	frappe.db.delete("Translation", {"source_text": ("like", "%Ask ALYF%")})


def _role():
	if not frappe.db.exists("Role", ROLE):
		frappe.get_doc({"doctype": "Role", "role_name": ROLE, "desk_access": 1}).insert(ignore_permissions=True)
	# carry over people who had the old Ask ALYF role, and give every Ask VVS user Flow's base role
	for user in set(frappe.get_all("Has Role", {"role": ("in", [OLD_ROLE, ROLE]), "parenttype": "User"}, pluck="parent")):
		missing = [r for r in (ROLE, FLOW_ROLE) if r not in frappe.get_roles(user) and frappe.db.exists("Role", r)]
		if missing:
			frappe.get_doc("User", user).add_roles(*missing)
	if frappe.db.exists("Role", OLD_ROLE):
		frappe.db.delete("Has Role", {"role": OLD_ROLE})
		frappe.delete_doc("Role", OLD_ROLE, ignore_permissions=True, force=True)


def _remove_old_flow_rows():
	"""Tool rows the standalone Flow app left (named without the `frappe/` prefix the built-in Flow uses)."""
	for name in OLD_FLOW_TOOLS:
		if frappe.db.exists("Flow Tool", name):
			frappe.db.delete("Flow Agent Tool", {"tool": name})
			frappe.db.delete("Flow Tool", {"name": name})


def _agent(title: str, model: str, tools: tuple, instructions: str):
	tools = [t for t in tools if frappe.db.exists("Flow Tool", t)]  # a tool missing (e.g. hook not synced yet) is skipped
	doc = frappe.get_doc("Flow Agent", title) if frappe.db.exists("Flow Agent", title) else frappe.new_doc("Flow Agent")
	if doc.is_new():
		doc.update({"title": title, "model": model, "enabled": 1, "max_iterations": 12})
	elif not frappe.db.exists("Flow Model", doc.model):
		doc.model = model
	doc.description = "VVS staff portal assistant" + (" (can propose changes)" if title == ACT_AGENT else " (read-only)")
	doc.instructions = instructions
	doc.set("tools", [{"tool": t} for t in tools])
	doc.set("roles", [{"role": ROLE}])
	doc.save(ignore_permissions=True)
