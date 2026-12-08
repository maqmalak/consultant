"""Extra Flow tools for the Ask VVS agents, registered through the `flow_tools` hook as Flow Tools
`pakistan_tax_consultancy/summarize` and `pakistan_tax_consultancy/show_chart` (Frappe's built-in Flow, v16.6x).

Flow's built-in `read` returns rows only; staff mostly ask for counts and totals ("returns waiting per stage",
"fees collected this month"), so `summarize` adds a permission-checked group-by. `show_chart` only describes a chart:
the portal reads its arguments from the run and draws it, so nothing is executed and no data leaves the site.
"""

from typing import Any

import frappe
from frappe import _
from frappe.model import default_fields
from frappe.flow import ToolContext, tool

AGGREGATES = {"count": "COUNT", "sum": "SUM", "avg": "AVG", "min": "MIN", "max": "MAX"}
CHART_TYPES = ("bar", "line", "pie", "donut")
MAX_GROUPS = 100


def _check_field(meta, fieldname: str, numeric: bool = False) -> None:
	if fieldname in default_fields and not numeric:
		return
	df = meta.get_field(fieldname)
	if not df:
		frappe.throw(_("{0} has no field {1}. Call describe first.").format(meta.name, fieldname))
	if numeric and df.fieldtype not in ("Currency", "Float", "Int", "Percent"):
		frappe.throw(_("{0} is not a number field.").format(fieldname))


@tool
def summarize(
	doctype: str,
	group_by: str | None = None,
	aggregate: str = "count",
	field: str | None = None,
	filters: dict | None = None,
	limit: int = 30,
	*,
	ctx: ToolContext,
) -> list[dict[str, Any]]:
	"""Count or total records, optionally grouped by one field, honouring the user's permissions.

	Use this instead of `read` for any "how many", "total", "average", "per status/month/consultant" question.
	`aggregate` is one of count, sum, avg, min, max; sum/avg/min/max need `field` (a Currency/Float/Int field).
	`group_by` is a fieldname of the DocType (e.g. "status", "tax_year", "assigned_to"); leave empty for one total.
	`filters` is a dict like {"status": "Draft"} or {"creation": [">=", "2026-01-01"]}.
	Returns rows of {group, value}, largest first (capped at 100 groups).
	"""
	meta = frappe.get_meta(doctype)
	agg = AGGREGATES.get((aggregate or "count").lower())
	if not agg:
		frappe.throw(_("aggregate must be one of {0}.").format(", ".join(AGGREGATES)))
	if agg != "COUNT":
		if not field:
			frappe.throw(_("{0} needs a field.").format(aggregate))
		_check_field(meta, field, numeric=True)
	if group_by:
		_check_field(meta, group_by)

	value = {agg: "*" if agg == "COUNT" else field, "as": "value"}
	fields: list[Any] = [value]
	if group_by:
		fields.insert(0, f"{group_by} as `group`")
	rows = frappe.get_list(
		doctype,
		filters=filters or {},
		fields=fields,
		group_by=group_by or None,
		order_by="value desc" if group_by else None,
		limit=min(max(int(limit or 30), 1), MAX_GROUPS) if group_by else 1,
	)
	return [{"group": r.get("group") if group_by else "Total", "value": r.get("value") or 0} for r in rows]


@tool
def show_chart(title: str, type: str, labels: list[str], datasets: list[dict[str, Any]], *, ctx: ToolContext) -> dict[str, Any]:
	"""Show a chart under your answer in the VVS portal.

	Call it after you have the numbers (from `summarize` or `read`); never invent values.
	`type` is bar, line, pie or donut. `labels` are the x-axis categories (or slices).
	`datasets` is a list of {"name": "Returns", "values": [numbers, one per label]}; pie/donut use only the first.
	Keep it to at most 24 labels and 4 datasets. Mention the key figures in your text as well.
	"""
	if type not in CHART_TYPES:
		frappe.throw(_("type must be one of {0}.").format(", ".join(CHART_TYPES)))
	if not labels or not datasets:
		frappe.throw(_("A chart needs labels and at least one dataset."))
	for d in datasets:
		if len(d.get("values") or []) != len(labels):
			frappe.throw(_("Each dataset needs exactly one value per label."))
	return {"status": "shown", "labels": len(labels), "datasets": len(datasets)}


def chart_spec(arguments: dict[str, Any]) -> dict[str, Any] | None:
	"""A `show_chart` call's arguments → the chart the portal draws (Frappe Charts shape), or None if malformed."""
	try:
		labels = [str(x) for x in arguments.get("labels") or []][:24]
		sets = [{"name": str(d.get("name") or ""), "values": [float(v or 0) for v in (d.get("values") or [])][: len(labels)]}
			for d in (arguments.get("datasets") or [])[:4] if isinstance(d, dict)]
	except (TypeError, ValueError, AttributeError):
		return None
	if not labels or not sets:
		return None
	return {"title": str(arguments.get("title") or "")[:120], "type": str(arguments.get("type") or "bar"),
		"data": {"labels": labels, "datasets": sets}}


@tool
def current_user(*, ctx: ToolContext) -> dict[str, Any]:
	"""Who is asking: the signed-in staff member's name, email and firm roles.

	Use it for "who am I", "my returns", "assigned to me" and similar questions (filter on the returned email).
	"""
	from pakistan_tax_consultancy.setup.guide_book import ROLES as FIRM_ROLES

	user = frappe.session.user
	full_name = frappe.db.get_value("User", user, "full_name") or user
	roles = [r for r in frappe.get_roles(user) if r in FIRM_ROLES or r in ("Ask VVS User",)]
	return {"email": user, "full_name": full_name, "roles": roles}
