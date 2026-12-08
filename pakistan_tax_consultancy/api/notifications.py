"""The portal header: notification bell (Frappe's Notification Log, what the desk bell shows) and the awesome bar
(Ctrl+K search over clients, returns, documents and help). Ported from the realestate header, on this app's API."""

import frappe
from frappe.utils import cint, strip_html

from pakistan_tax_consultancy.permissions import get_scope


def _signed_in():
	if frappe.session.user == "Guest":
		frappe.throw(frappe._("Please sign in."), frappe.PermissionError)


def _href(doctype, name, client):
	"""Where a notification leads inside the React portal (None: no page for it)."""
	if not doctype or not name:
		return None
	if client:
		return {"Tax Return": f"/returns/{name}", "Tax Document": "/documents", "Client Message": "/messages",
			"Payment Proof": "/payments", "Tax Engagement": "/payments", "Generated Document": "/vault"}.get(doctype)
	return {"Tax Return": f"/staff/returns/{name}", "Tax Client": f"/staff/clients/{name}",
		"Client Conversation": f"/staff/inbox?view=all&c={name}", "Consultation Request": "/staff/consultations",
		"Payment Proof": "/staff/payments", "Site Visit": "/staff/visits", "Tax Document": "/staff/queue/documents",
		"Generated Document": "/staff/vault", "CRM Lead": f"/crm/leads/{name}", "CRM Deal": f"/crm/deals/{name}",
		"Lead Prospect": "/crm/finder"}.get(doctype)


@frappe.whitelist(methods=["GET"])
def bell(limit: int = 20):
	_signed_in()
	client = get_scope() == "client"
	rows = frappe.get_all("Notification Log", {"for_user": frappe.session.user}, ["name", "subject", "email_content", "type",
		"document_type", "document_name", "read", "creation", "from_user"], order_by="creation desc", limit=min(cint(limit) or 20, 50))
	for r in rows:
		r.subject = strip_html(r.subject or "")[:200]
		r.email_content = strip_html(r.email_content or "")[:240]
		r.href = _href(r.document_type, r.document_name, client)
	unread = frappe.db.count("Notification Log", {"for_user": frappe.session.user, "read": 0})
	return {"items": rows, "unread": unread}


@frappe.whitelist(methods=["POST"])
def mark_read(name: str | None = None):
	_signed_in()
	filters = {"for_user": frappe.session.user, "read": 0}
	if name:
		filters["name"] = name
	for n in frappe.get_all("Notification Log", filters, pluck="name", limit=500):
		frappe.db.set_value("Notification Log", n, "read", 1, update_modified=False)


@frappe.whitelist(methods=["GET"])
def search(q: str = ""):
	"""Awesome bar results grouped by kind; every query runs through the caller's own record permissions."""
	_signed_in()
	q = (q or "").strip()
	if len(q) < 2:
		return []
	like = f"%{q}%"
	client = get_scope() == "client"
	out = []
	if not client:
		from pakistan_tax_consultancy.api.staff import search_clients

		for c in search_clients(q, page_length=6):
			out.append({"kind": "Client", "title": c.client_name, "hint": " · ".join(filter(None, [c.client_type, c.cnic_masked, c.mobile])),
				"href": f"/staff/clients/{c.name}"})
	if not client and set(frappe.get_roles()) & {"Sales User", "Sales Manager", "System Manager"}:
		for r in frappe.get_list("CRM Lead", or_filters={"lead_name": ("like", like), "mobile_no": ("like", like), "organization": ("like", like)},
				fields=["name", "lead_name", "status", "source", "mobile_no"], filters={"converted": 0}, order_by="modified desc", limit_page_length=5):
			out.append({"kind": "CRM lead", "title": r.lead_name or r.name, "hint": " · ".join(filter(None, [r.status, r.source, r.mobile_no])),
				"href": f"/crm/leads/{r.name}"})
		for r in frappe.get_list("CRM Deal", or_filters={"lead_name": ("like", like), "mobile_no": ("like", like)},
				fields=["name", "lead_name", "status", "mobile_no"], order_by="modified desc", limit_page_length=5):
			out.append({"kind": "CRM deal", "title": r.lead_name or r.name, "hint": " · ".join(filter(None, [r.status, r.mobile_no])),
				"href": f"/crm/deals/{r.name}"})
	for r in frappe.get_list("Tax Return", or_filters={"name": ("like", like), "client_name": ("like", like), "tax_year": ("like", like)},
			fields=["name", "client_name", "tax_year", "workflow_state"], order_by="modified desc", limit_page_length=6):
		out.append({"kind": "Tax return", "title": f"{r.client_name} · TY{r.tax_year}", "hint": f"{r.name} · {r.workflow_state}",
			"href": f"/returns/{r.name}" if client else f"/staff/returns/{r.name}"})
	for d in frappe.get_list("Tax Document", or_filters={"document_type": ("like", like), "document_name": ("like", like),
			"client_name": ("like", like)}, fields=["name", "document_type", "document_name", "client_name", "tax_year", "tax_client", "status"],
			order_by="modified desc", limit_page_length=6):
		out.append({"kind": "Document", "title": d.document_name or d.document_type, "hint": " · ".join(filter(None,
			[None if client else d.client_name, f"TY{d.tax_year}" if d.tax_year else None, d.status])),
			"href": "/vault" if client else f"/staff/vault?client={d.tax_client}"})
	if not client:
		out.extend(_record_types(q))
	for f in frappe.get_all("FAQ", {"published": 1, "question": ("like", like)}, ["name", "question"], limit=4):
		out.append({"kind": "Help", "title": f.question, "hint": "FAQ", "href": "/faq", "external": True})
	return out


# Record types the portal has its own page for; every other one of the app's types opens its list in Desk.
PORTAL_PAGES = {
	"Tax Client": "/staff/clients", "Tax Return": "/staff/returns", "Site Visit": "/staff/visits", "Tax Document": "/staff/vault",
	"Payment Proof": "/staff/payments", "Consultation Request": "/staff/consultations", "Tax Consultancy Settings": "/staff/settings",
	"Service Package": "/staff/content?tab=packages", "Service": "/staff/content?tab=services", "FAQ": "/staff/content?tab=faq",
	"Tax Update": "/staff/content?tab=updates", "Testimonial": "/staff/content?tab=testimonials", "Tax Year": "/staff/content?tab=years",
	"Document Type": "/staff/content?tab=doctypes", "Promo Code": "/staff/content?tab=promo",
}
MODULE = "Pakistan Income Tax Consultancy"
ADMIN_ROLES = {"System Manager", "Tax Admin"}
# Setup (tax rules, rates, website, settings) and sensitive records (audit trail, OTPs, raw leads, broadcasts): the
# awesome bar offers these to admins only. Everyone else sees the day-to-day types they may read.
ADMIN_ONLY = {
	"Tax Slab Setting", "Tax Regime", "Withholding Tax Section", "Tax Credit Rule", "Tax Year", "Document Type",
	"Document Requirement Rule", "Service", "Service Package", "Promo Code", "FAQ", "Tax Update", "Testimonial", "Quick Reply",
	"Tax Consultancy Settings", "Portal Integration Settings", "Firm Website Settings",
	"Tax Audit Event", "OTP Request", "Lead Prospect", "WhatsApp Broadcast",
}


def _record_types(q: str) -> list[dict]:
	"""The app's record types (DocTypes) whose name matches, that the user may read: "tax slab" → Tax Slab Setting.
	Setup and sensitive types (ADMIN_ONLY) are offered to admins only."""
	words = q.lower().split()
	admin = frappe.session.user == "Administrator" or bool(ADMIN_ROLES & set(frappe.get_roles()))
	hits = []
	for dt in frappe.get_all("DocType", {"module": MODULE, "istable": 0}, ["name", "issingle"], order_by="name asc"):
		if (dt.name in ADMIN_ONLY and not admin) or not all(w in dt.name.lower() for w in words) \
				or not frappe.has_permission(dt.name, "read"):
			continue
		page = PORTAL_PAGES.get(dt.name)
		slug = frappe.scrub(dt.name).replace("_", "-")
		hits.append({"kind": "Record type", "title": dt.name, "hint": "Open in the portal" if page else ("Settings in Desk" if dt.issingle else "List in Desk"),
			"href": page or f"/desk/{slug}", "external": not page})
		if len(hits) >= 6:
			break
	return hits
