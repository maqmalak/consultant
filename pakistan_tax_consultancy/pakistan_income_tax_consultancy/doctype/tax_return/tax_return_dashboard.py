"""Connections tab of the Tax Return form: records that link to it, and the main records it links to.

Generated from the link fields (see git history); edit freely. internal_links = this form's own link fields."""


def get_data():
	return {
		"fieldname": "tax_return",
		"internal_links": {
			"Tax Client": "tax_client",
		},
		"transactions": [
			{"label": "Client", "items": ["Tax Client"]},
			{"label": "Returns & Filing", "items": ["Tax Calculation", "Tax Scenario", "Tax Review", "Tax Approval", "Review Comment", "Filing Record"]},
			{"label": "Documents", "items": ["Tax Document", "Generated Document"]},
			{"label": "Engagements & Payments", "items": ["Tax Engagement"]},
			{"label": "Client Contact", "items": ["Client Message"]},
		],
	}
