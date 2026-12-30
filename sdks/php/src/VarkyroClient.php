<?php

declare(strict_types=1);

namespace Varkyro;

use RuntimeException;

/**
 * Lightweight, dependency-free Varkyro REST API v1 client for PHP 8.1+.
 */
final class VarkyroClient
{
    private string $apiKey;
    private string $baseUrl;
    private int $timeoutSeconds;

    public function __construct(
        string $apiKey,
        string $baseUrl = 'https://varkyro.com',
        int $timeoutSeconds = 15
    ) {
        $trimmedKey = trim($apiKey);
        if ($trimmedKey === '') {
            throw new RuntimeException('Varkyro API key is required.');
        }
        $this->apiKey = $trimmedKey;
        $this->baseUrl = rtrim($baseUrl, '/');
        $this->timeoutSeconds = max(1, $timeoutSeconds);
    }

    /** @param array<string, mixed> $payload */
    public function sendEmail(array $payload): array
    {
        return $this->request('POST', '/api/v1/emails', $payload);
    }

    /** @param array<int, array<string, mixed>> $emails */
    public function sendBatch(array $emails): array
    {
        return $this->request('POST', '/api/v1/emails/batch', ['emails' => $emails]);
    }

    public function listEmails(string $direction = 'sending'): array
    {
        $dir = $direction === 'receiving' ? 'receiving' : 'sending';
        return $this->request('GET', '/api/v1/emails?direction=' . rawurlencode($dir));
    }

    public function listDomains(): array
    {
        return $this->request('GET', '/api/v1/domains');
    }

    /** @param array<string, mixed> $payload */
    public function createDomain(array $payload): array
    {
        return $this->request('POST', '/api/v1/domains', $payload);
    }

    public function verifyDomain(string $domainId): array
    {
        return $this->request('POST', '/api/v1/domains/' . rawurlencode($domainId) . '/verify', []);
    }

    public function listTemplates(): array
    {
        return $this->request('GET', '/api/v1/templates');
    }

    public function listWebhooks(): array
    {
        return $this->request('GET', '/api/v1/webhooks');
    }

    public function listRequests(int $limit = 50): array
    {
        return $this->request('GET', '/api/v1/requests?limit=' . max(1, min($limit, 200)));
    }

    /** @param array<string, mixed>|null $body */
    public function request(string $method, string $path, ?array $body = null): array
    {
        $url = $this->baseUrl . '/' . ltrim($path, '/');
        $ch = curl_init($url);
        if ($ch === false) {
            throw new RuntimeException('Failed to initialize cURL handle.');
        }

        $headers = [
            'Authorization: Bearer ' . $this->apiKey,
            'Accept: application/json',
            'User-Agent: varkyro-php/1.0.0',
        ];

        curl_setopt($ch, CURLOPT_CUSTOMREQUEST, strtoupper($method));
        curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
        curl_setopt($ch, CURLOPT_TIMEOUT, $this->timeoutSeconds);

        if ($body !== null) {
            $encoded = json_encode($body, JSON_THROW_ON_ERROR);
            $headers[] = 'Content-Type: application/json';
            curl_setopt($ch, CURLOPT_POSTFIELDS, $encoded);
        }

        curl_setopt($ch, CURLOPT_HTTPHEADER, $headers);
        $raw = curl_exec($ch);
        $statusCode = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $curlError = curl_error($ch);
        curl_close($ch);

        if ($raw === false) {
            throw new RuntimeException('Varkyro network error: ' . $curlError);
        }

        /** @var array<string, mixed> $decoded */
        $decoded = json_decode($raw, true);
        if (!is_array($decoded)) {
            $decoded = ['raw' => $raw];
        }

        if ($statusCode < 200 || $statusCode >= 300) {
            $msg = isset($decoded['error']) && is_string($decoded['error'])
                ? $decoded['error']
                : 'HTTP ' . $statusCode;
            throw new RuntimeException('Varkyro API error (' . $statusCode . '): ' . $msg);
        }

        return $decoded;
    }
}
