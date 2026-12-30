import unittest
import http.server
import threading
import json
import socket
from varkyro import VarkyroClient, VarkyroAuthenticationError, compute_webhook_signature, verify_webhook_signature

class MockHandler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        auth = self.headers.get("Authorization")
        if auth != "Bearer vk_py_test_key":
            self.send_response(401)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(b'{"error": "Unauthorized"}')
            return

        if self.path == "/api/v1/domains":
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"domains": [{"id": "dom_py", "domainName": "py.varkyro.test"}]}).encode("utf-8"))
            return

        self.send_response(404)
        self.end_headers()

    def do_POST(self):
        content_length = int(self.headers.get("Content-Length", 0))
        if content_length > 0:
            self.rfile.read(content_length)

        auth = self.headers.get("Authorization")
        if auth != "Bearer vk_py_test_key":
            self.send_response(401)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(b'{"error": "Unauthorized"}')
            return

        if self.path == "/api/v1/emails":
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"id": "eml_py_1", "status": "Queued (Sandbox)"}).encode("utf-8"))
            return

        if self.path == "/api/v1/domain-health/scan":
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"report": {"domain": "py.varkyro.test", "overallScore": 92}}).encode("utf-8"))
            return

        if self.path == "/api/v1/mmd/otp/issue":
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"id": "otp_py_1", "status": "Pending"}).encode("utf-8"))
            return

        self.send_response(404)
        self.end_headers()

    def log_message(self, format, *args):
        pass

class TestPythonSDK(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = http.server.HTTPServer(("127.0.0.1", 0), MockHandler)
        cls.port = cls.server.server_address[1]
        cls.thread = threading.Thread(target=cls.server.serve_forever)
        cls.thread.daemon = True
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def test_client_requests_and_webhooks(self):
        base_url = f"http://127.0.0.1:{self.port}"
        client = VarkyroClient(api_key="vk_py_test_key", base_url=base_url)

        # 1. Test Domain Listing
        doms = client.domains.list()
        self.assertEqual(len(doms), 1)
        self.assertEqual(doms[0]["domainName"], "py.varkyro.test")

        # 2. Test Email Sending with Region
        res = client.emails.send(to="test@example.com", subject="Hello Python", region="ap-south-1")
        self.assertEqual(res["id"], "eml_py_1")

        # 3. Test Domain Health Scan & OTP Issue (zero plaintext code leak)
        health = client.domain_health.scan(domain="py.varkyro.test")
        self.assertEqual(health["report"]["overallScore"], 92)
        issued = client.otp.issue(recipient="test@example.com", channel="email", purpose="login")
        self.assertNotIn("code", issued)

        # 4. Test Bad Auth
        bad_client = VarkyroClient(api_key="bad_token", base_url=base_url)
        with self.assertRaises(VarkyroAuthenticationError):
            bad_client.domains.list()

        # 4. Test HMAC Webhook verification
        payload = '{"id": "evt_py", "event": "email.delivered"}'
        ts = 1760000000
        secret = "whsec_py_secret"
        sig = compute_webhook_signature(secret, ts, payload)

        valid = verify_webhook_signature(
            payload=payload,
            signature_header=f"sha256={sig}",
            timestamp_header=ts,
            secret=secret,
            tolerance_seconds=120,
            now_epoch=1760000010
        )
        self.assertTrue(valid)

if __name__ == "__main__":
    unittest.main()
