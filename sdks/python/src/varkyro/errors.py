class VarkyroError(Exception):
    def __init__(self, message, status_code=None, request_id=None, details=None):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.request_id = request_id
        self.details = details or {}

class VarkyroAuthenticationError(VarkyroError):
    pass

class VarkyroNotFoundError(VarkyroError):
    pass

class VarkyroRateLimitError(VarkyroError):
    def __init__(self, message, retry_after=None, request_id=None, details=None):
        super().__init__(message, status_code=429, request_id=request_id, details=details)
        self.retry_after = retry_after

class VarkyroValidationError(VarkyroError):
    pass
