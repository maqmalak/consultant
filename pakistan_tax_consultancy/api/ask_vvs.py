"""Ask VVS: Frappe's built-in Flow assistant (Frappe v16.6x) inside the React staff portal.

A thin layer over Flow sessions so the portal never renders model output itself:
- replies come back as sanitised HTML (Markdown rendered and cleaned on the server);
- the portal page the user is on is passed to the agent as a one-line context note (hidden again when shown);
- `show_chart` tool calls become charts under the reply; a paused run's approval batch becomes Approve / Reject.
Modes map to two Flow Agents set up by setup/ask_vvs.py: "Ask" is read-only, "Agent" may create and update records.
A turn runs in Flow's flow-server process: `send` starts it, the portal calls `poll` until it ends.

Access: Flow lets only "Flow User"s chat and the two agents are limited to "Ask VVS User"; set_access gives both.
"""

import json
import re

import frappe
from frappe import _
from frappe.utils import cint
from frappe.utils.html_utils import sanitize_html

from pakistan_tax_consultancy.setup.ask_vvs import ACT_AGENT, ASK_AGENT, FLOW_ROLE, ROLE

STAFF_ROLES = ("Tax Admin", "Tax Consultant", "Tax Reviewer", "Tax Approver", "Filing Officer", "Field Officer", "Data Entry Officer")
AGENTS = {"Ask": ASK_AGENT, "Agent": ACT_AGENT}
MODES = {v: k for k, v in AGENTS.items()}
PORTAL_RECORDS = (
	("Tax Return", r"^/staff/returns/([^/]+)"),
	("Tax Client", r"^/staff/clients/([^/]+)"),
	("Site Visit", r"^/staff/visits/([^/]+)"),
	("CRM Lead", r"^/crm/leads/([^/]+)"),
	("CRM Deal", r"^/crm/deals/([^/]+)"),
)
CONTEXT_RE = re.compile(r"^\[Portal page: [^\]\n]*\]\n+")
STEP_LABELS = {"find_doctypes": "Looking up record types", "describe": "Reading the {doctype} layout",
	"read_records": "Reading {doctype}", "run_report": "Running a report", "pakistan_tax_consultancy__summarize":
	"Counting {doctype}", "pakistan_tax_consultancy__show_chart": "Drawing a chart",
	"pakistan_tax_consultancy__current_user": "Checking who you are",
	"create": "Creating {doctype}", "update": "Updating {doctype}", "run_action": "{action} on {doctype}"}


# ----------------------------------------------------------------------------------------------- access
def has_access(user: str | None = None) -> bool:
	user = user or frappe.session.user
	return user == "Administrator" or {ROLE, FLOW_ROLE} <= set(frappe.get_roles(user))


def flow_available() -> bool:
	return frappe.db.table_exists("Flow Agent") and frappe.get_meta("Flow Agent").has_field("roles")


def _require_access():
	if not flow_available():
		frappe.throw(_("Ask VVS needs Frappe's built-in Flow (Frappe v16.6x)."))
	if not has_access():
		frappe.throw(_("Ask VVS is not switched on for your account. Ask an admin to give you access on the Team page."),
			frappe.PermissionError)


# ----------------------------------------------------------------------------------------------- payload shaping
def _html(markdown_text: str) -> str:
	return sanitize_html(frappe.utils.md_to_html(markdown_text or "") or "")


def _args(call: dict) -> dict:
	try:
		args = json.loads((call.get("function") or {}).get("arguments") or "{}")
	except (TypeError, ValueError):
		return {}
	return args if isinstance(args, dict) else {}


def _step(call: dict) -> dict:
	name = (call.get("function") or {}).get("name") or ""
	args = _args(call)
	label = STEP_LABELS.get(name, name.replace("_", " ").capitalize())
	try:
		label = label.format(doctype=args.get("doctype") or "records", action=str(args.get("action") or "Action").capitalize())
	except (KeyError, IndexError):
		pass
	return {"label": label, "status": "done"}


def _conversation(doc) -> dict:
	"""A Flow Session → what the drawer shows: messages, the steps and charts of each reply, and pending approvals."""
	from pakistan_tax_consultancy.services.ask_vvs_tools import chart_spec

	messages, steps, charts = [], [], []
	for row in doc.messages:
		if row.role == "user":
			messages.append({"id": row.name, "role": "user", "text": CONTEXT_RE.sub("", row.content or "")})
			steps, charts = [], []
		elif row.role == "assistant":
			for call in json.loads(row.tool_calls) if row.tool_calls else []:
				steps.append(_step(call))
				if (call.get("function") or {}).get("name", "").endswith("show_chart") and (spec := chart_spec(_args(call))):
					charts.append(spec)
			if (row.content or "").strip():
				messages.append({"id": row.name, "role": "assistant", "html": _html(row.content), "steps": steps, "charts": charts})
				steps, charts = [], []

	pending, run_name = [], None
	run = frappe.db.get_value("Flow Run", {"session": doc.name}, ["name", "status", "questions", "error"], as_dict=True,
		order_by="creation desc")
	if run and run.status == "Paused":
		run_name = run.name
		for q in json.loads(run.questions or "[]"):
			summary = q.get("prompt") or _approval_text(q.get("name"), q.get("args"))
			pending.append({"call_id": q.get("id"), "summary_html": _html(summary), "summary": summary})
	elif run and run.status == "Failed" and messages and messages[-1]["role"] == "user":
		messages.append({"id": f"{run.name}-error", "role": "assistant", "error": True,
			"html": _html(_("Ask VVS could not answer this: {0}").format(_friendly(run.error)))})
	return {"name": doc.name, "title": doc.title or _("New chat"), "mode": MODES.get(doc.agent, "Ask"),
		"messages": messages, "pending": pending, "run": run_name, "running": bool(run and run.status == "Running")}


def _approval_text(name: str | None, args) -> str:
	"""A proposed call in words: "Update Tax Return RET-0001: status → Approved"."""
	args = args if isinstance(args, dict) else {}
	verb = (name or "").rpartition("__")[2].replace("_", " ").capitalize() or _("Change")
	target = " ".join(str(x) for x in (args.get("doctype"), ", ".join(args.get("names") or []) or args.get("name")) if x)
	values = args.get("values")
	if not isinstance(values, dict):
		records = args.get("records")
		values = records[0] if isinstance(records, list) and records and isinstance(records[0], dict) else {}
	detail = ", ".join(f"{k} → {v}" for k, v in list(values.items())[:6])
	return f"**{verb}** {target}" + (f": {detail}" if detail else "")


def _friendly(error: str | None) -> str:
	text = (error or "").strip()
	if "api key" in text.lower() or "AuthenticationError" in text or "401" in text:
		return _("the AI provider rejected the API key. An admin needs to enter a valid key in Flow Provider.")
	if "RateLimit" in text or "429" in text or "quota" in text.lower():
		return _("the AI provider's usage limit was reached. Try again later or check the account's billing.")
	if "Stopped by user" in text:
		return _("you stopped it.")
	return re.sub(r"\s+", " ", text)[:300] or _("unknown error")


def _context(path: str | None) -> str:
	path = (path or "").split("?")[0]
	for doctype, pattern in PORTAL_RECORDS:
		m = re.match(pattern, path)
		if m and m.group(1) != "new" and frappe.db.exists(doctype, m.group(1)):
			return f"[Portal page: {doctype} {m.group(1)}]\n\n"
	return f"[Portal page: {path or '/'}]\n\n" if path else ""


def _load(name: str, ptype: str = "write"):
	from frappe.flow.api.api import _load_session

	return _load_session(name, ptype)


def _session(name: str | None, mode: str = "Ask"):
	"""The user's session if it uses the agent for `mode`, else a new one bound to it."""
	from frappe.flow.lib.session import new_session

	agent = AGENTS.get(mode) or ASK_AGENT
	if mode == "Agent" and not agent_mode_allowed():
		frappe.throw(_("Agent mode is not available for your account."), frappe.PermissionError)
	if not frappe.db.exists("Flow Agent", agent):
		frappe.throw(_("Ask VVS is not set up yet: an admin needs to connect an AI provider in Desk → Flow, then run migrate."))
	if name and frappe.db.exists("Flow Session", name):
		doc = _load(name)
		if doc.agent == agent:
			_refresh_model(doc)
			return doc
	return new_session(agent, approval_mode="Ask" if _has_approval_modes() else None)


def _refresh_model(doc) -> None:
	"""The flow server copies the provider key into a session only when it is created, so a chat started before the
	key was added (or changed) keeps failing with "No api_key credential". Re-send the model's current credentials."""
	model = doc.model or frappe.db.get_value("Flow Agent", doc.agent, "model")
	if not model:
		return
	try:
		doc._send_model(model)
	except Exception:
		frappe.log_error(title="Ask VVS: could not refresh the chat's model credentials")


def _has_approval_modes() -> bool:
	df = frappe.get_meta("Flow Session").get_field("approval_mode")
	return bool(df and "Ask" in (df.options or "").split("\n"))


def agent_mode_allowed() -> bool:
	return frappe.session.user == "Administrator" or bool(set(frappe.get_roles()) & {*STAFF_ROLES, "System Manager"})


def _sync(doc):
	"""Pull the flow server's log into the session (transcript rows, run status, approvals)."""
	from frappe.flow.lib.session import sync_with_retry

	try:
		sync_with_retry(doc)
	except frappe.ValidationError:
		frappe.log_error(title="Ask VVS sync failed")
	doc.reload()
	return doc


def _call(fn):
	"""Run a Flow call, turning "flow server not running" into a message staff can act on."""
	from frappe.flow.lib.session import FlowServerDown

	try:
		return fn()
	except FlowServerDown:
		frappe.throw(_("The AI service (flow-server) is not running on this server. Ask an admin to start it."))


def _mine(filters: dict | None = None) -> dict:
	return {"owner": frappe.session.user, "source": "Manual", "agent": ("in", list(AGENTS.values())), **(filters or {})}


# ----------------------------------------------------------------------------------------------- endpoints
@frappe.whitelist(methods=["GET"])
def status():
	"""What the portal needs to show the Ask VVS button (and why it may be unavailable)."""
	installed = flow_available()
	roles = set(frappe.get_roles())
	admin = frappe.session.user == "Administrator" or bool(roles & {"Tax Admin", "System Manager"})
	out = {"installed": installed, "has_access": installed and has_access(), "can_manage": admin, "configured": False,
		"enabled": False, "agent_mode": False}
	if installed:
		from frappe.flow import is_enabled

		out.update(configured=bool(is_enabled()), enabled=bool(frappe.db.get_value("Flow Agent", ASK_AGENT, "enabled")),
			agent_mode=bool(frappe.db.get_value("Flow Agent", ACT_AGENT, "enabled")) and agent_mode_allowed())
	return out


@frappe.whitelist(methods=["GET"])
def conversations(limit: int = 20):
	_require_access()
	return frappe.get_all("Flow Session", filters=_mine(), fields=["name", "title", "modified"], order_by="modified desc",
		limit=min(cint(limit) or 20, 50))


@frappe.whitelist(methods=["GET"])
def open_conversation(conversation: str | None = None):
	_require_access()
	if conversation and frappe.db.exists("Flow Session", conversation):
		return _conversation(_call(lambda: _sync(_load(conversation, "read"))))
	latest = frappe.get_all("Flow Session", filters=_mine(), pluck="name", order_by="modified desc", limit=1)
	return open_conversation(latest[0]) if latest else new_conversation()


@frappe.whitelist(methods=["POST"])
def new_conversation(mode: str = "Ask"):
	_require_access()
	return _conversation(_call(lambda: _session(None, mode)))


@frappe.whitelist(methods=["POST"])
def send(message: str, conversation: str | None = None, mode: str = "Ask", path: str | None = None):
	"""Start a turn; the portal then calls `poll` until `running` is false. A new chat starts if `mode` changed."""
	_require_access()
	message = (message or "").strip()
	if not message:
		frappe.throw(_("Type a question first."))

	def go():
		doc = _sync(_session(conversation, mode))
		if frappe.db.exists("Flow Run", {"session": doc.name, "status": "Paused"}):
			doc.cancel_pending()  # a new message declines the proposals still waiting
			_sync(doc)
		doc.chat(_context(path) + message[:8000])
		return _sync(doc)

	return _conversation(_call(go))


@frappe.whitelist(methods=["GET"])
def poll(conversation: str):
	"""The chat as it stands; `running` stays true until the turn ends (or pauses for approval)."""
	_require_access()
	return _conversation(_call(lambda: _sync(_load(conversation, "read"))))


@frappe.whitelist(methods=["POST"])
def decide(conversation: str, approve: int, call_id: str | None = None):
	"""Approve or reject the change(s) the assistant proposed: one answer for the whole batch."""
	_require_access()

	def go():
		doc = _sync(_load(conversation))
		pending = _conversation(doc)["pending"]
		if not pending:
			frappe.throw(_("There is nothing waiting for approval in this chat."))
		answer = "Approve" if cint(approve) else "Deny"
		doc.resume({p["call_id"]: answer for p in pending})
		return _sync(doc)

	return _conversation(_call(go))


@frappe.whitelist(methods=["POST"])
def stop(conversation: str):
	"""Stop the running turn, or drop the proposals waiting for approval."""
	_require_access()

	def go():
		doc = _sync(_load(conversation))
		if frappe.db.exists("Flow Run", {"session": doc.name, "status": "Paused"}):
			doc.cancel_pending()
		elif frappe.db.exists("Flow Run", {"session": doc.name, "status": "Running"}):
			doc.abort()
		return _sync(doc)

	return _conversation(_call(go))


@frappe.whitelist(methods=["POST"])
def set_access(user: str, enabled: int):
	"""Team page switch: give or remove a staff member's Ask VVS access (Ask VVS User + Flow User)."""
	if frappe.session.user != "Administrator" and not set(frappe.get_roles()) & {"Tax Admin", "System Manager"}:
		frappe.throw(_("Only an admin can change Ask VVS access."), frappe.PermissionError)
	if not set(frappe.get_roles(user)) & set(STAFF_ROLES):
		frappe.throw(_("Ask VVS is for team members only."))
	doc = frappe.get_doc("User", user)
	roles = [r for r in (ROLE, FLOW_ROLE) if frappe.db.exists("Role", r)]
	if cint(enabled):
		doc.add_roles(*roles)
	else:
		doc.remove_roles(*roles)
	from pakistan_tax_consultancy.audit import log_event

	log_event("Update", reference_doctype="User", reference_name=user, details={"ask_vvs_access": bool(cint(enabled))})
	return {"user": user, "enabled": has_access(user)}
