"""Connections tab of the Tax Calculation form: records that link to it, and the main records it links to.

Generated from the link fields (see git history); edit freely. internal_links = this form's own link fields."""


def get_data():
	return {
		"fieldname": "latest_calculation",
		"non_standard_fieldnames": {
			"Tax Scenario": "applied_calculation",
		},
		"internal_links": {
			"Tax Client": "tax_client",
		},
		"transactions": [
			{"label": "Client", "items": ["Tax Client"]},
			{"label": "Returns & Filing", "items": ["Tax Return", "Tax Scenario"]},
		],
	}
