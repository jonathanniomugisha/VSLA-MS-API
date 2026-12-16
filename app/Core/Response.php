<?php
namespace App\Core;
class Response {
    public static function json(array $data, int $status=200): never {
        http_response_code($status);
        $json = json_encode(
            $data,
            JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE
        );
        if ($json === false) {
            http_response_code(500);
            $json = '{"success":false,"message":"Unable to encode response"}';
        }
        echo $json;
        exit;
    }
}
