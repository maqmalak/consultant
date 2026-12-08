"""Connections tab of the Tax Regime form: records that link to it, and the main records it links to.

Generated from the link fields (see git history); edit freely. internal_links = this form's own link fields."""


def get_data():
	return {
		"fieldname": "tax_regime",
		"transactions": [
			{"label": "Returns & Filing", "items": ["Tax Return", "Tax Calculation"]},
			{"label": "Setup", "items": ["Tax Slab Setting", "Document Requirement Rule"]},
		],
	}
