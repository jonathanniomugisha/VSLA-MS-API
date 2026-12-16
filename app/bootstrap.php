<?php
declare(strict_types=1);
set_error_handler(static function (int $severity, string $message, string $file, int $line): bool {
    if (!(error_reporting() & $severity)) {
        return false;
    }
    throw new ErrorException($message, 0, $severity, $file, $line);
});

use App\Core\Router;
use App\Core\Response;
use App\Core\Database;
use App\Core\Auth;
use App\Controllers\ApiController;

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header('Referrer-Policy: no-referrer');
header('Cache-Control: no-store');
$origin=$_SERVER['HTTP_ORIGIN']??'';
$allowedOrigins=array_filter(array_map('trim',explode(',',$_ENV['CORS_ALLOWED_ORIGINS']??'')));
$originAllowed=is_string($origin)&&$origin!==''&&in_array($origin,$allowedOrigins,true);
if($originAllowed){
    header('Access-Control-Allow-Origin: '.$origin);
    header('Vary: Origin',false);
    header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS');
    header('Access-Control-Allow-Headers: Authorization, Content-Type');
    header('Access-Control-Max-Age: 600');
}
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    if($origin!==''&&!$originAllowed)Response::json(['success'=>false,'message'=>'Origin is not allowed'],403);
    http_response_code(204);
    exit;
}

try {
    $db = Database::connection();
    $router = new Router();
    $api = new ApiController($db);

    $router->get('/api/health', function () use ($db): never {
        $requiredTables=['users','vsla_groups','savings','loans','repayments','repayment_requests','fines','audit_logs'];
        $existingTables=$db->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN);
        $missingTables=array_values(array_diff($requiredTables,$existingTables));
        if($missingTables)Response::json(['success'=>false,'message'=>'Database schema is incomplete','data'=>['missing_tables'=>$missingTables]],503);
        Response::json(['success'=>true,'data'=>['status'=>'ok','database'=>'connected','schema'=>'ready']]);
    });
    $router->post('/api/register', fn() => $api->register());
    $router->post('/api/login', fn() => $api->login());
    $router->get('/api/me', fn() => $api->me());
    $router->get('/api/admin/users', fn() => $api->adminUsers());
    $router->get('/api/admin/users/{id}', fn($p) => $api->showAdminUser((int)$p['id']));
    $router->post('/api/admin/users', fn() => $api->createAdminUser());
    $router->put('/api/admin/users/{id}', fn($p) => $api->updateAdminUser((int)$p['id']));
    $router->get('/api/admin/audit-logs', fn() => $api->auditLogs());

    $router->get('/api/groups', fn() => $api->groups());
    $router->post('/api/groups', fn() => $api->createGroup());
    $router->get('/api/groups/{id}', fn($p) => $api->showGroup((int)$p['id']));
    $router->put('/api/groups/{id}', fn($p) => $api->updateGroup((int)$p['id']));
    $router->delete('/api/groups/{id}', fn($p) => $api->deleteGroup((int)$p['id']));

    $router->get('/api/members', fn() => $api->members());
    $router->post('/api/members', fn() => $api->createMember());
    $router->get('/api/members/{id}', fn($p) => $api->showMember((int)$p['id']));
    $router->put('/api/members/{id}', fn($p) => $api->updateMember((int)$p['id']));
    $router->delete('/api/members/{id}', fn($p) => $api->deleteMember((int)$p['id']));
    $router->put('/api/members/{id}/approval', fn($p) => $api->approveMember((int)$p['id']));

    $router->get('/api/savings', fn() => $api->savings());
    $router->get('/api/savings/members', fn() => $api->savingsMembers());
    $router->post('/api/savings', fn() => $api->createSaving());

    $router->get('/api/loans', fn() => $api->loans());
    $router->post('/api/loans', fn() => $api->createLoan());
    $router->get('/api/loans/{id}', fn($p) => $api->showLoan((int)$p['id']));
    $router->put('/api/loans/{id}/decision', fn($p) => $api->decideLoan((int)$p['id']));
    $router->delete('/api/loans/{id}', fn($p) => $api->deleteLoan((int)$p['id']));

    $router->get('/api/repayment-requests', fn() => $api->repaymentRequests());
    $router->post('/api/repayment-requests', fn() => $api->createRepaymentRequest());
    $router->put('/api/repayment-requests/{id}/decision', fn($p) => $api->decideRepaymentRequest((int)$p['id']));
    $router->get('/api/repayments', fn() => $api->repayments());
    $router->post('/api/repayments', fn() => $api->createRepayment());

    $router->get('/api/fines', fn() => $api->fines());
    $router->post('/api/fines', fn() => $api->createFine());
    $router->put('/api/fines/{id}', fn($p) => $api->updateFine((int)$p['id']));

    $router->get('/api/reports/group-summary', fn() => $api->groupSummary());
    $uri = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
    $scriptName = str_replace('\\', '/', $_SERVER['SCRIPT_NAME'] ?? '');
    $basePath = rtrim(str_replace('\\', '/', dirname($scriptName)), '/');
    if ($basePath !== '' && $basePath !== '/' && ($uri === $basePath || str_starts_with($uri, $basePath.'/'))) {
        $uri = substr($uri, strlen($basePath));
    }
    if ($uri === '') {
        $uri = '/';
    }
    $router->dispatch($_SERVER['REQUEST_METHOD'], $uri);
} catch (Throwable $e) {
    error_log((string)$e);
    $status=500;
    $message='Server error';
    if ($e instanceof PDOException) {
        $sqlState=(string)$e->getCode();
        $driverCode=(int)($e->errorInfo[1]??0);
        if (str_starts_with($sqlState,'08')||in_array($driverCode,[2002,2003,2005],true)) {
            $status=503;
            $message='Database unavailable';
        } elseif ($sqlState==='23000') {
            $status=409;
            $message='Request conflicts with existing data';
        } elseif (str_starts_with($sqlState,'22')) {
            $status=422;
            $message='Request data is outside the supported range';
        }
    }
    $response = ['success'=>false,'message'=>$message];
    if (filter_var($_ENV['APP_DEBUG'] ?? 'false', FILTER_VALIDATE_BOOLEAN)) {
        $response['error'] = $e->getMessage();
    }
    Response::json($response, $status);
}
