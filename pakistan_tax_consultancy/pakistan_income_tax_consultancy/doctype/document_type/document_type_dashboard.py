"""Connections tab of the Document Type form: records that link to it, and the main records it links to.

Generated from the link fields (see git history); edit freely. internal_links = this form's own link fields."""


def get_data():
	return {
		"fieldname": "document_type",
		"transactions": [
			{"label": "Documents", "items": ["Tax Document"]},
			{"label": "Setup", "items": ["Document Requirement Rule"]},
		],
	}
