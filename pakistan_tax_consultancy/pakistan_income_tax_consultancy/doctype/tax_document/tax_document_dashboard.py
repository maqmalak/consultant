"""Connections tab of the Tax Document form: records that link to it, and the main records it links to.

Generated from the link fields (see git history); edit freely. internal_links = this form's own link fields."""


def get_data():
	return {
		"internal_links": {
			"Tax Client": "tax_client",
			"Tax Engagement": "tax_engagement",
			"Tax Return": "tax_return",
		},
		"transactions": [
			{"label": "Client", "items": ["Tax Client"]},
			{"label": "Returns & Filing", "items": ["Tax Return"]},
			{"label": "Engagements & Payments", "items": ["Tax Engagement"]},
		],
	}
