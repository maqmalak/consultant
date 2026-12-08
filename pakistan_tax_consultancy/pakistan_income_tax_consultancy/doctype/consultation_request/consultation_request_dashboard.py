"""Connections tab of the Consultation Request form: records that link to it, and the main records it links to.

Generated from the link fields (see git history); edit freely. internal_links = this form's own link fields."""


def get_data():
	return {
		"internal_links": {
			"CRM Lead": "lead",
		},
		"transactions": [
			{"label": "Client", "items": ["CRM Lead"]},
		],
	}
