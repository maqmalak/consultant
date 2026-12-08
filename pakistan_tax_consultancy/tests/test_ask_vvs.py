# Copyright (c) 2026, maqmalak and contributors
# For license information, please see license.txt
"""Ask VVS on Frappe Flow: safe HTML, portal context, reply shaping, the summary tool, and who may reach Flow.
No test calls an AI provider."""

import json
from types import SimpleNamespace

import frappe
from frappe.tests import IntegrationTestCase

from pakistan_tax_consultancy.api import ask_vvs


class TestAskVvs(IntegrationTestCase):
	def setUp(self):
		if not ask_vvs.flow_available():
			self.skipTest("needs Frappe's built-in Flow (v16.6x)")
		frappe.set_user("Administrator")

	def tearDown(self):
		frappe.set_user("Administrator")

	def _demo(self, role):
		return frappe.db.get_value("Has Role", {"role": role, "parenttype": "User", "parent": ("like", "%@demo.taxportal.example")}, "parent")

	def test_model_output_is_sanitised(self):
		html = ask_vvs._html("**ok** <script>alert(1)</script> <img src=x onerror=alert(1)> [x](javascript:alert(1))\n\n| a |\n|---|\n| 1 |")
		self.assertIn("<strong>ok</strong>", html)
		self.assertIn("<table", html)
		for bad in ("<script", "onerror", "javascript:"):
			self.assertNotIn(bad, html)

	def test_portal_context_is_hidden_again(self):
		name = frappe.db.get_value("Tax Return", {}, "name")
		if name:
			self.assertEqual(ask_vvs._context(f"/staff/returns/{name}"), f"[Portal page: Tax Return {name}]\n\n")
		self.assertEqual(ask_vvs._context("/staff/returns/does-not-exist"), "[Portal page: /staff/returns/does-not-exist]\n\n")
		self.assertEqual(ask_vvs.CONTEXT_RE.sub("", ask_vvs._context("/staff") + "How many?"), "How many?")

	def test_conversation_shape(self):
		call = lambda n, a: {"id": n, "type": "function", "function": {"name": n, "arguments": json.dumps(a)}}  # noqa: E731
		doc = SimpleNamespace(name="no-such-session", title="t", agent=ask_vvs.ASK_AGENT, messages=[
			SimpleNamespace(name="1", role="user", content="[Portal page: /staff]\n\n<b>hi</b>", tool_calls=None),
			SimpleNamespace(name="2", role="assistant", content="", tool_calls=json.dumps([
				call("pakistan_tax_consultancy__summarize", {"doctype": "Tax Return"}),
				call("pakistan_tax_consultancy__show_chart", {"title": "By stage", "type": "bar", "labels": ["Draft"], "datasets": [{"name": "n", "values": [3]}]})])),
			SimpleNamespace(name="3", role="tool", content="{}", tool_calls=None),
			SimpleNamespace(name="4", role="assistant", content="**3** drafts", tool_calls=None)])
		out = ask_vvs._conversation(doc)
		self.assertEqual(out["mode"], "Ask")
		self.assertEqual(out["messages"][0], {"id": "1", "role": "user", "text": "<b>hi</b>"})  # shown as text, never as HTML
		reply = out["messages"][1]
		self.assertIn("<strong>3</strong>", reply["html"])
		self.assertEqual([s["label"] for s in reply["steps"]], ["Counting Tax Return", "Drawing a chart"])
		self.assertEqual(reply["charts"][0]["data"]["labels"], ["Draft"])
		self.assertEqual(out["pending"], [])

	def test_summarize_respects_fields(self):
		from pakistan_tax_consultancy.services.ask_vvs_tools import summarize

		rows = summarize.func("Tax Return", group_by="workflow_state", ctx=None)
		self.assertEqual(sum(r["value"] for r in rows), frappe.db.count("Tax Return"))
		self.assertRaises(frappe.ValidationError, summarize.func, "Tax Return", group_by="name; drop table x", ctx=None)
		self.assertRaises(frappe.ValidationError, summarize.func, "Tax Return", aggregate="sum", field="tax_client", ctx=None)

	def test_clients_cannot_reach_flow(self):
		client = frappe.db.get_value("Has Role", {"role": "Client", "parenttype": "User"}, "parent")
		if not client:
			self.skipTest("needs a client user")
		frappe.set_user(client)
		self.assertFalse(ask_vvs.status()["has_access"])
		self.assertRaises(frappe.PermissionError, ask_vvs.send, "hi")
		self.assertNotIn("Flow User", frappe.get_roles(client))  # Flow itself refuses anyone without it
		frappe.set_user("Administrator")
		for agent in (ask_vvs.ASK_AGENT, ask_vvs.ACT_AGENT):
			if frappe.db.exists("Flow Agent", agent):
				roles = [r.role for r in frappe.get_doc("Flow Agent", agent).roles]
				self.assertEqual(roles, [ask_vvs.ROLE])

	def test_only_admins_switch_access(self):
		staff, consultant = self._demo("Filing Officer"), self._demo("Tax Consultant")
		if not (staff and consultant):
			self.skipTest("needs demo staff")
		frappe.set_user(consultant)
		self.assertRaises(frappe.PermissionError, ask_vvs.set_access, staff, 1)
		frappe.set_user("Administrator")
		self.assertTrue(ask_vvs.set_access(staff, 1)["enabled"])
		self.assertFalse(ask_vvs.set_access(staff, 0)["enabled"])
		client = frappe.db.get_value("Has Role", {"role": "Client", "parenttype": "User"}, "parent")
		if client:
			self.assertRaises(frappe.ValidationError, ask_vvs.set_access, client, 1)
