"""Connections tab of the Payment Proof form: records that link to it, and the main records it links to.

Generated from the link fields (see git history); edit freely. internal_links = this form's own link fields."""


def get_data():
	return {
		"internal_links": {
			"Payment Entry": "payment_entry",
			"Sales Invoice": "sales_invoice",
			"Tax Client": "tax_client",
			"Tax Engagement": "tax_engagement",
		},
		"transactions": [
			{"label": "Client", "items": ["Tax Client"]},
			{"label": "Engagements & Payments", "items": ["Tax Engagement", "Sales Invoice", "Payment Entry"]},
		],
	}
