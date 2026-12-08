app_name = "pakistan_tax_consultancy"
app_title = "Pakistan Tax Consultancy"
app_publisher = "maqmalak"
app_description = "Pakistan FBR income tax filing and tax consultancy management"
app_email = "maqmalak@gmail.com"
app_license = "mit"
required_apps = ["erpnext", "crm", "whatsapp"]

# Desk apps screen (/desk) tiles, each limited to the firm's team (apps_screen.py)
_LOGO = "/assets/pakistan_tax_consultancy/images/"
add_to_apps_screen = [
	{"name": "pakistan_tax_consultancy", "title": "Pakistan Income Tax Consultancy", "logo": _LOGO + "vvs-mark.svg",
		"route": "/desk/pakistan-income-tax-consultancy", "has_permission": "pakistan_tax_consultancy.apps_screen.is_staff"},
	{"name": "pakistan_tax_consultancy", "title": "VVS Portal", "logo": _LOGO + "vvs-mark.svg",
		"route": "/portal/staff", "has_permission": "pakistan_tax_consultancy.apps_screen.is_staff"},
	{"name": "pakistan_tax_consultancy", "title": "Ask VVS", "logo": _LOGO + "ask-vvs.svg",
		"route": "/portal/staff?ask=1", "has_permission": "pakistan_tax_consultancy.apps_screen.can_ask_vvs"},
	{"name": "pakistan_tax_consultancy", "title": "Guide Book", "logo": _LOGO + "guide-book.svg",
		"route": "/portal/staff/help", "has_permission": "pakistan_tax_consultancy.apps_screen.is_staff"},
]

# Ask VVS runs on Frappe's built-in Flow (v16.6x). Flow itself limits who may chat (Flow User role, per-agent roles), so
# clients never reach it; these tools are synced as `pakistan_tax_consultancy/<name>` Flow Tools on every migrate.
flow_tools = [
	"pakistan_tax_consultancy.services.ask_vvs_tools.summarize",
	"pakistan_tax_consultancy.services.ask_vvs_tools.show_chart",
	"pakistan_tax_consultancy.services.ask_vvs_tools.current_user",
]

# Fixtures: structure only. Content (services, packages, document types, tax years, slabs, FAQs) is seeded once by
# setup/content.py and then owned by the admin, so a migrate never overwrites their edits.
fixtures = [
	{"dt": "Role", "filters": [[
		"role_name", "in", [
			"Tax Admin", "Tax Consultant", "Tax Reviewer", "Tax Approver",
			"Filing Officer", "Field Officer", "Data Entry Officer", "Client"
		]
	]]},
	{"dt": "Workspace", "filters": [["module", "=", "Pakistan Income Tax Consultancy"]]},
]

after_install = "pakistan_tax_consultancy.setup.install.after_migrate"
after_migrate = [
	"pakistan_tax_consultancy.setup.install.after_migrate",
	"pakistan_tax_consultancy.setup.content.seed",
]

# Website
# -------
# Public pages are www/ Jinja pages; the React portal is one SPA page serving every /portal/* route.
website_route_rules = [
	{"from_route": "/portal/<path:app_path>", "to_route": "portal"},
	{"from_route": "/services/<slug>", "to_route": "services/service"},
	{"from_route": "/tax-updates/<slug>", "to_route": "tax-updates/post"},
]
website_context = {
	"favicon": "/assets/pakistan_tax_consultancy/images/favicon.svg",
	"splash_image": "/assets/pakistan_tax_consultancy/images/favicon.svg",
}
update_website_context = "pakistan_tax_consultancy.www_helpers.update_website_context"
role_home_page = {"Client": "portal"}
home_page = "home"

# Permissions
# -----------
jinja = {"methods": ["pakistan_tax_consultancy.services.documents.ptc_firm",
	"pakistan_tax_consultancy.services.documents.ptc_logo", "pakistan_tax_consultancy.services.documents.ptc_money",
	"pakistan_tax_consultancy.services.documents.ptc_date", "pakistan_tax_consultancy.services.simulator.ptc_scenario_report"]}

# Record-level isolation: hooks can only deny, never grant (DocPerm decides the kind of
# access; these functions decide which records).

_CLIENT_LINKED = ("Tax Engagement", "Tax Document", "Tax Return", "Tax Calculation", "Tax Review", "Tax Approval",
	"Filing Record", "Review Comment", "Payment Proof", "Client Message", "Generated Document", "Tax Scenario")

permission_query_conditions = {
	"Tax Client": "pakistan_tax_consultancy.permissions.tax_client_query",
	"Site Visit": "pakistan_tax_consultancy.permissions.site_visit_query",
	"Consultation Request": "pakistan_tax_consultancy.permissions.consultation_query",
	**{dt: "pakistan_tax_consultancy.permissions.client_linked_query" for dt in _CLIENT_LINKED},
}

has_permission = {
	"Tax Client": "pakistan_tax_consultancy.permissions.tax_client_has_permission",
	"Site Visit": "pakistan_tax_consultancy.permissions.site_visit_has_permission",
	"Consultation Request": "pakistan_tax_consultancy.permissions.consultation_has_permission",
	**{dt: "pakistan_tax_consultancy.permissions.client_linked_has_permission" for dt in _CLIENT_LINKED},
}

# Document Events
# ---------------
# Users may only link records to clients they can access (also through the REST API).

doc_events = {
	dt: {"validate": "pakistan_tax_consultancy.permissions.validate_client_link"}
	for dt in ("Tax Client",) + _CLIENT_LINKED
}
# website content changed -> drop the cached pages and the cached firm/service data
for _dt in ("Service", "Service Package", "FAQ", "Testimonial", "Tax Update", "Tax Year"):
	doc_events[_dt] = {"on_update": "pakistan_tax_consultancy.www_helpers.on_content_change",
		"on_trash": "pakistan_tax_consultancy.www_helpers.on_content_change"}

# WhatsApp (team inbox on the `whatsapp` app — services/wa_inbox.py)
before_request = ["pakistan_tax_consultancy.services.wa_inbox.install_mock"]
before_job = ["pakistan_tax_consultancy.services.wa_inbox.install_mock"]
whatsapp_access_guard = ["pakistan_tax_consultancy.services.wa_inbox.access_guard"]
# Frappe CRM's WhatsApp hooks expect the older frappe_whatsapp field names
extend_doctype_class = {"WhatsApp Message": "pakistan_tax_consultancy.services.wa_compat.CrmWhatsAppCompat"}
doc_events["WhatsApp Message"] = {
	"validate": "pakistan_tax_consultancy.services.wa_inbox.link_party",
	"after_insert": "pakistan_tax_consultancy.services.wa_inbox.on_message",
}
# Frappe CRM: a won deal becomes a Tax Client; field prospects become CRM leads
doc_events["CRM Deal"] = {"on_update": "pakistan_tax_consultancy.services.crm.on_deal_update"}
doc_events["Site Visit"] = {"after_insert": "pakistan_tax_consultancy.services.crm.on_site_visit"}

# Scheduled Tasks
# ---------------

scheduler_events = {
	"daily": ["pakistan_tax_consultancy.tasks.daily"],
}

# Rate limits for the public endpoints are declared on the functions (frappe.rate_limiter.rate_limit).
