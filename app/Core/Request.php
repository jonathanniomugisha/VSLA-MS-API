<?php
namespace App\Core;
class Request {
    public static function body(): array {
        $contentType = strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '')[0]));
        if ((int)($_SERVER['CONTENT_LENGTH'] ?? 0) > 1048576) {
            Response::json(['success'=>false,'message'=>'Request body exceeds the 1 MB limit'], 413);
        }
        if ($contentType === 'multipart/form-data') {
            return self::validateFields($_POST);
        }

        $raw = file_get_contents('php://input');
        if ($raw === false || trim($raw) === '') {
            return [];
        }
        if (strlen($raw) > 1048576) {
            Response::json(['success'=>false,'message'=>'Request body exceeds the 1 MB limit'], 413);
        }

        if ($contentType === 'application/x-www-form-urlencoded') {
            parse_str($raw, $fields);
            return self::validateFields($fields);
        }

        try {
            $data = json_decode($raw, false, 512, JSON_THROW_ON_ERROR);
        } catch (\JsonException $e) {
            Response::json(['success'=>false,'message'=>'Request body must be valid JSON with double-quoted property names and string values'], 400);
        }

        if (!is_object($data)) {
            Response::json(['success'=>false,'message'=>'Request body must be a JSON object'], 422);
        }

        return self::validateFields(get_object_vars($data));
    }

    private static function validateFields(array $fields): array {
        foreach ($fields as $field => $value) {
            if (is_array($value) || is_object($value)) {
                Response::json([
                    'success'=>false,
                    'message'=>'Request fields must contain scalar values',
                    'errors'=>[$field=>'Must be a string, number, boolean, or null'],
                ], 422);
            }
        }

        return $fields;
    }
}
