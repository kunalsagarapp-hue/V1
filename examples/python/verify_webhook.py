import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "sdks" / "python" / "src"))

from varkyro import compute_webhook_signature, verify_webhook_signature  # noqa: E402


def main() -> None:
    secret = os.environ.get("WEBHOOK_SIGNING_SECRET", "replace_with_webhook_secret")
    timestamp = "1760000000"
    raw_body = '{"id":"evt_demo","event":"email.delivered","to":"user@example.com"}'

    signature_header = compute_webhook_signature(secret, timestamp, raw_body)
    is_valid = verify_webhook_signature(
        payload=raw_body,
        signature_header=signature_header,
        timestamp_header=timestamp,
        secret=secret,
        tolerance_seconds=300,
        now_epoch_seconds=1760000030,
    )
    print("Signature verified:", is_valid)


if __name__ == "__main__":
    main()
