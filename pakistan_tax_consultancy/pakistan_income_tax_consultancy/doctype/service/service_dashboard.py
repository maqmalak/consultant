"""Connections tab of the Service form: records that link to it, and the main records it links to.

Generated from the link fields (see git history); edit freely. internal_links = this form's own link fields."""


def get_data():
	return {
		"fieldname": "service",
		"transactions": [
			{"label": "Engagements & Payments", "items": ["Tax Engagement"]},
			{"label": "Client Contact", "items": ["Consultation Request"]},
			{"label": "Setup", "items": ["Service Package", "Promo Code", "Document Requirement Rule", "Testimonial"]},
		],
	}
