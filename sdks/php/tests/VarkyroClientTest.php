<?php

declare(strict_types=1);

require_once __DIR__ . '/../src/WebhookVerifier.php';

use Varkyro\WebhookVerifier;

$body = '{"event":"email.delivered","emailId":"eml_123"}';
$secret = 'whsec_test_secret';
$sig = WebhookVerifier::sign($body, $secret);

if (!WebhookVerifier::verify($body, $sig, $secret)) {
    fwrite(STDERR, "FAIL: expected valid HMAC signature to verify\n");
    exit(1);
}
if (WebhookVerifier::verify($body, 'v1=invalid', $secret)) {
    fwrite(STDERR, "FAIL: expected invalid HMAC signature to fail\n");
    exit(1);
}

echo "OK: Varkyro PHP WebhookVerifier assertions passed\n";
