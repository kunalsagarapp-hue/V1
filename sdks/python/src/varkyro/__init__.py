from .client import VarkyroClient
from .errors import (
    VarkyroError,
    VarkyroAuthenticationError,
    VarkyroNotFoundError,
    VarkyroRateLimitError,
    VarkyroValidationError
)
from .webhooks import compute_webhook_signature, verify_webhook_signature

Varkyro = VarkyroClient

__all__ = [
    "Varkyro",
    "VarkyroClient",
    "VarkyroError",
    "VarkyroAuthenticationError",
    "VarkyroNotFoundError",
    "VarkyroRateLimitError",
    "VarkyroValidationError",
    "compute_webhook_signature",
    "verify_webhook_signature"
]

