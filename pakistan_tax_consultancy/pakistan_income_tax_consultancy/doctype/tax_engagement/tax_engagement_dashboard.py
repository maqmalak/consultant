"""Connections tab of the Tax Engagement form: records that link to it, and the main records it links to.

Generated from the link fields (see git history); edit freely. internal_links = this form's own link fields."""


def get_data():
	return {
		"fieldname": "tax_engagement",
		"internal_links": {
			"Sales Invoice": "sales_invoice",
			"Tax Client": "tax_client",
		},
		"transactions": [
			{"label": "Client", "items": ["Tax Client"]},
			{"label": "Returns & Filing", "items": ["Tax Return"]},
			{"label": "Documents", "items": ["Tax Document"]},
			{"label": "Engagements & Payments", "items": ["Payment Proof", "Sales Invoice"]},
		],
	}
