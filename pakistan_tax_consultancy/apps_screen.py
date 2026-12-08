"""Tiles on the Desk apps screen (/desk), declared through the `add_to_apps_screen` hook.

Since the Frappe v16.6x upgrade the Desk start page is the Apps screen, which shows only apps that declare the hook
(the old Desktop Icon grid, where the Guide Book icon lived, is being retired). Each tile checks who may see it:
the firm's team gets the portal and the Guide Book; Ask VVS also needs the Ask VVS access switch (Team page).
"""

import frappe

from pakistan_tax_consultancy.setup.guide_book import ROLES as STAFF_ROLES


def is_staff() -> bool:
	return frappe.session.user == "Administrator" or bool(set(STAFF_ROLES) & set(frappe.get_roles()))


def can_ask_vvs() -> bool:
	from pakistan_tax_consultancy.api import ask_vvs

	return ask_vvs.flow_available() and ask_vvs.has_access()
