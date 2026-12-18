<?php
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

$baseUrl = rtrim($argv[1] ?? 'http://localhost/VSLA_MS_API/public', '/');

function request(string $baseUrl, string $path, string $method = 'GET', ?string $body = null): array
{
    $headers = "Accept: application/json\r\n";
    if ($body !== null) {
        $headers .= "Content-Type: application/json\r\n";
    }
    $context = stream_context_create([
        'http' => [
            'method' => $method,
            'header' => $headers,
            'content' => $body ?? '',
            'ignore_errors' => true,
            'timeout' => 5,
        ],
    ]);

    $responseBody = file_get_contents($baseUrl . $path, false, $context);
    if ($responseBody === false) {
        throw new RuntimeException('Could not connect to ' . $baseUrl . $path);
    }
    $responseHeaders = $http_response_header ?? [];
    if (!$responseHeaders || !preg_match('/^HTTP\/\S+\s+(\d{3})/', $responseHeaders[0], $match)) {
        throw new RuntimeException('The server returned an invalid HTTP response.');
    }

    return [(int)$match[1], $responseBody];
}

function expectStatus(string $name, int $expected, int $actual): void
{
    if ($actual !== $expected) {
        throw new RuntimeException("{$name}: expected HTTP {$expected}, got {$actual}.");
    }
    echo "PASS {$name} ({$actual})\n";
}

[$status, $body] = request($baseUrl, '/api/health');
expectStatus('GET /api/health', 200, $status);
$health = json_decode($body, true, 512, JSON_THROW_ON_ERROR);
if (($health['success'] ?? false) !== true
    || ($health['data']['status'] ?? null) !== 'ok'
    || ($health['data']['database'] ?? null) !== 'connected'
    || ($health['data']['schema'] ?? null) !== 'ready') {
    throw new RuntimeException('Health endpoint did not report a ready API, database, and schema.');
}

[$status] = request($baseUrl, '/api/me');
expectStatus('Unauthenticated GET /api/me', 401, $status);

[$status] = request($baseUrl, '/api/login', 'POST', 'not-json');
expectStatus('Malformed JSON to POST /api/login', 400, $status);

[$status] = request($baseUrl, '/api/health', 'POST');
expectStatus('Unsupported POST /api/health', 405, $status);
