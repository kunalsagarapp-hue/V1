import hmac
import hashlib
import time

def compute_webhook_signature(secret: str, timestamp: int, payload: str) -> str:
    content = f"{timestamp}.{payload}".encode("utf-8")
    return hmac.new(secret.encode("utf-8"), content, hashlib.sha256).hexdigest()

def verify_webhook_signature(
    payload: str,
    signature_header: str,
    timestamp_header: int,
    secret: str,
    tolerance_seconds: int = 300,
    now_epoch: int = None
) -> bool:
    now = now_epoch if now_epoch is not None else int(time.time())
    ts = int(timestamp_header)

    if tolerance_seconds > 0 and abs(now - ts) > tolerance_seconds:
        return False

    clean_sig = signature_header.replace("sha256=", "").strip()
    expected = compute_webhook_signature(secret, ts, payload)

    return hmac.compare_digest(clean_sig, expected)
