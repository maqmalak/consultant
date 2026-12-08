"""Connections tab of the Tax Year form: records that link to it, and the main records it links to.

Generated from the link fields (see git history); edit freely. internal_links = this form's own link fields."""


def get_data():
	return {
		"fieldname": "tax_year",
		"transactions": [
			{"label": "Returns & Filing", "items": ["Tax Return", "Tax Calculation", "Tax Scenario"]},
			{"label": "Documents", "items": ["Tax Document", "Generated Document"]},
			{"label": "Engagements & Payments", "items": ["Tax Engagement"]},
			{"label": "Setup", "items": ["Tax Slab Setting", "Tax Credit Rule", "Withholding Tax Section", "Document Requirement Rule"]},
			{"label": "Other", "items": ["WhatsApp Broadcast"]},
		],
	}
