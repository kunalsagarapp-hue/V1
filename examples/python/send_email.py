import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "sdks" / "python" / "src"))

from varkyro import Varkyro, VarkyroError  # noqa: E402


def main() -> None:
    api_key = os.environ.get("VARKYRO_API_KEY", "")
    if not api_key:
        raise SystemExit("VARKYRO_API_KEY environment variable is required.")

    client = Varkyro(
        api_key=api_key,
        base_url=os.environ.get("VARKYRO_BASE_URL", "http://127.0.0.1:3000"),
    )

    try:
        sent = client.emails.send(
            from_address="ops@yourdomain.com",
            to="user@example.com",
            cc=["audit@yourdomain.com"],
            reply_to="support@yourdomain.com",
            subject="Welcome from Python SDK",
            html="<p>Transactional delivery authenticated cleanly.</p>",
            region="ap-south-1",
            strict_residency=True,
        )
        print("Sent:", sent["id"], sent["status"], sent.get("region"))

        health = client.domain_health.scan("varkyro.com", region="ap-south-1")
        report = health.get("report", health)
        print("Domain Health:", report.get("overallScore"), report.get("grade"))
    except VarkyroError as exc:
        print(f"Varkyro API error ({exc.status_code}): {exc.message}")


if __name__ == "__main__":
    main()
