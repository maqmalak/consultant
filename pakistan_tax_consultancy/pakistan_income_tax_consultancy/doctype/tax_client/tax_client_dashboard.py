"""Connections tab of the Tax Client form: records that link to it, and the main records it links to.

Generated from the link fields (see git history); edit freely. internal_links = this form's own link fields."""


def get_data():
	return {
		"fieldname": "tax_client",
		"transactions": [
			{"label": "Returns & Filing", "items": ["Tax Return", "Tax Calculation", "Tax Scenario", "Tax Review", "Tax Approval", "Review Comment", "Filing Record"]},
			{"label": "Documents", "items": ["Tax Document", "Generated Document"]},
			{"label": "Engagements & Payments", "items": ["Tax Engagement", "Payment Proof"]},
			{"label": "Client Contact", "items": ["Site Visit", "Client Message", "Client Conversation", "Tax Audit Event"]},
		],
	}
