<?php
// https://ib-fix.com/ganenet → the live site of גננת להיום. Deployed by .github/workflows/ibfix.yml (only this folder).
// The address below is written by the workflow from config/site.json.
$site = 'https://ganenet-lahayom.israelb014.workers.dev';
$path = isset($_SERVER['REQUEST_URI']) ? parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) : '';
$rest = trim(preg_replace('#^/ganenet#', '', (string) $path), '/');
$to = $site . '/';
if ($rest === 'app') $to = $site . '/app/';
if (in_array($rest, ['terms', 'privacy', 'delete-account'], true)) $to = $site . '/' . $rest;
header('Cache-Control: no-store, max-age=0');
header('Location: ' . $to, true, 302);
