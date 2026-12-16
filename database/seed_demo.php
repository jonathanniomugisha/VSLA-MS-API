<?php
declare(strict_types=1);

use App\Core\Database;
use Dotenv\Dotenv;

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require dirname(__DIR__) . '/vendor/autoload.php';

Dotenv::createImmutable(dirname(__DIR__))->safeLoad();

if (($_ENV['APP_ENV'] ?? '') !== 'local') {
    fwrite(STDERR, "Demo seeding is permitted only when APP_ENV=local.\n");
    exit(1);
}

$db = Database::connection();
$groups = [
    ['name' => 'Icyizere Demo VSLA', 'location' => 'Gasabo, Kigali'],
    ['name' => 'Twitezimbere Demo VSLA', 'location' => 'Huye District'],
];
$userTemplates = [
    ['role' => 'chairperson', 'label' => 'Chairperson', 'status' => 'active'],
    ['role' => 'treasurer', 'label' => 'Treasurer', 'status' => 'active'],
    ['role' => 'secretary', 'label' => 'Secretary', 'status' => 'active'],
    ['role' => 'auditor', 'label' => 'Auditor', 'status' => 'active'],
    ['role' => 'member', 'label' => 'Member Active', 'status' => 'active'],
    ['role' => 'member', 'label' => 'Member Pending', 'status' => 'pending'],
];

$admin = $db->query("SELECT id FROM users WHERE role='admin' AND status='active' ORDER BY id LIMIT 1")->fetch();
if (!$admin) {
    fwrite(STDERR, "An active admin account is required before demo seeding.\n");
    exit(1);
}

$groupCheck = $db->prepare("SELECT COUNT(*) FROM vsla_groups WHERE name=?");
$userCheck = $db->prepare("SELECT COUNT(*) FROM users WHERE email=?");
foreach ($groups as $group) {
    $groupCheck->execute([$group['name']]);
    if ((int)$groupCheck->fetchColumn() > 0) {
        fwrite(STDERR, "A demo group already exists; no changes were made.\n");
        exit(1);
    }
}
foreach ($groups as $groupIndex => $group) {
    foreach ($userTemplates as $templateIndex => $template) {
        $email = sprintf('demo.%s.g%d@example.invalid', strtolower(str_replace(' ', '.', $template['label'])), $groupIndex + 1);
        $userCheck->execute([$email]);
        if ((int)$userCheck->fetchColumn() > 0) {
            fwrite(STDERR, "A demo user already exists; no changes were made.\n");
            exit(1);
        }
    }
}

$insertGroup = $db->prepare("INSERT INTO vsla_groups(name,location,meeting_day,share_value,created_by) VALUES(?,?,NULL,0,?)");
$insertUser = $db->prepare("INSERT INTO users(full_name,email,password_hash,role,group_id,status) VALUES(?,?,?,?,?,?)");
$insertAudit = $db->prepare("INSERT INTO audit_logs(user_id,action,entity,entity_id,details) VALUES(?,?,?,?,?)");
$createdGroups = [];
$credentials = [];

$db->beginTransaction();
try {
    foreach ($groups as $groupIndex => $group) {
        $insertGroup->execute([$group['name'], $group['location'], $admin['id']]);
        $groupId = (int)$db->lastInsertId();
        $createdGroups[] = ['id' => $groupId, 'name' => $group['name'], 'location' => $group['location']];
        $insertAudit->execute([
            $admin['id'],
            'create',
            'group',
            $groupId,
            json_encode(['demo_seed' => true]),
        ]);

        foreach ($userTemplates as $template) {
            $email = sprintf('demo.%s.g%d@example.invalid', strtolower(str_replace(' ', '.', $template['label'])), $groupIndex + 1);
            $password = bin2hex(random_bytes(16));
            $fullName = sprintf('Demo %s %d', $template['label'], $groupIndex + 1);
            $insertUser->execute([
                $fullName,
                $email,
                password_hash($password, PASSWORD_DEFAULT),
                $template['role'],
                $groupId,
                $template['status'],
            ]);
            $userId = (int)$db->lastInsertId();
            $insertAudit->execute([
                $admin['id'],
                'create',
                'user',
                $userId,
                json_encode([
                    'demo_seed' => true,
                    'role' => $template['role'],
                    'group_id' => $groupId,
                    'status' => $template['status'],
                ]),
            ]);
            $credentials[] = [
                'name' => $fullName,
                'email' => $email,
                'role' => $template['role'],
                'status' => $template['status'],
                'temporary_password' => $password,
            ];
        }
    }
    $db->commit();
} catch (Throwable $e) {
    if ($db->inTransaction()) {
        $db->rollBack();
    }
    throw $e;
}

echo json_encode(
    ['groups' => $createdGroups, 'users' => $credentials],
    JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES
) . PHP_EOL;
