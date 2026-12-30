# Varkyro PHP SDK

Official PHP 8.1+ client for the Varkyro Email Infrastructure API v1.

## Quick Start

```php
<?php

use Varkyro\VarkyroClient;
use Varkyro\WebhookVerifier;

$client = new VarkyroClient(getenv('VARKYRO_API_KEY') ?: '', 'https://varkyro.com');

$sent = $client->sendEmail([
    'from' => 'Varkyro <auth@yourdomain.com>',
    'to' => 'user@example.com',
    'subject' => 'Welcome to Varkyro',
    'html' => '<p>Hello from PHP!</p>',
]);

$batch = $client->sendBatch([
    ['from' => 'ops@yourdomain.com', 'to' => 'a@example.com', 'subject' => 'Receipt'],
    ['from' => 'ops@yourdomain.com', 'to' => 'b@example.com', 'subject' => 'Digest'],
]);

$isValid = WebhookVerifier::verify($rawBody, $sigHeader, getenv('VARKYRO_WEBHOOK_SECRET') ?: '');
```

## Verification Status

Requires PHP 8.1+ with `ext-curl` and `ext-json`.
Run smoke test: `php tests/VarkyroClientTest.php`
