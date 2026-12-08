"""Connections tab of the Promo Code form: records that link to it, and the main records it links to.

Generated from the link fields (see git history); edit freely. internal_links = this form's own link fields."""


def get_data():
	return {
		"fieldname": "promo_code",
		"transactions": [
			{"label": "Engagements & Payments", "items": ["Tax Engagement"]},
		],
	}
