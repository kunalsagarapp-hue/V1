<?php

declare(strict_types=1);

namespace Varkyro;

final class WebhookVerifier
{
    public static function sign(string $rawBody, string $secret): string
    {
        return 'v1=' . hash_hmac('sha256', $rawBody, $secret);
    }

    public static function verify(string $rawBody, string $signatureHeader, string $secret): bool
    {
        if ($rawBody === '' || $signatureHeader === '' || $secret === '') {
            return false;
        }
        $expected = self::sign($rawBody, $secret);
        return hash_equals($expected, trim($signatureHeader));
    }
}
