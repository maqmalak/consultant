"""Connections tab of the Tax Slab Setting form: records that link to it, and the main records it links to.

Generated from the link fields (see git history); edit freely. internal_links = this form's own link fields."""


def get_data():
	return {
		"fieldname": "slab_setting",
		"transactions": [
			{"label": "Returns & Filing", "items": ["Tax Calculation"]},
		],
	}
