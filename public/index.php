<?php
declare(strict_types=1);
require dirname(__DIR__) . '/vendor/autoload.php';
use Dotenv\Dotenv;
$dotenv = Dotenv::createImmutable(dirname(__DIR__));
$dotenv->safeLoad();
require dirname(__DIR__) . '/app/bootstrap.php';
