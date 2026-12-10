<?php
/* =========================================================
   T.B Music - API (backend)
   Bewaart de muziekbibliotheek en de weekplanning.
   ========================================================= */
header('Content-Type: application/json; charset=utf-8');

const DATA_FILE  = __DIR__ . '/data/station.json';
const UPLOAD_DIR = __DIR__ . '/uploads/';
const ALLOWED    = ['mp3', 'm4a', 'aac', 'ogg', 'oga', 'wav', 'flac', 'opus'];
const DAYS       = ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo'];

function load_data() {
    $d = file_exists(DATA_FILE) ? (json_decode(file_get_contents(DATA_FILE), true) ?: []) : [];
    $d['library'] = $d['library'] ?? [];
    $d['days']    = $d['days'] ?? [];
    foreach (DAYS as $k) $d['days'][$k] = array_values($d['days'][$k] ?? []);
    return $d;
}
function save_data($d) {
    if (!is_dir(dirname(DATA_FILE))) mkdir(dirname(DATA_FILE), 0755, true);
    file_put_contents(DATA_FILE, json_encode($d, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), LOCK_EX);
}
function tb_cut($s, $n) { return function_exists("mb_substr") ? mb_substr($s, 0, $n) : substr($s, 0, $n); }
function out($x, $code = 200) {
    http_response_code($code);
    echo json_encode($x, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

$action = $_GET['action'] ?? $_POST['action'] ?? '';
$body   = json_decode(file_get_contents('php://input'), true) ?: [];

switch ($action) {

    case 'schedule': // openbaar: luisteraars halen hier de planning op
        $d = load_data();
        out([
            'serverTime' => (int) round(microtime(true) * 1000),
            'library'    => $d['library'],
            'days'       => $d['days'],
        ]);

    case 'upload':
        if (empty($_FILES['file'])) out(['error' => 'Geen bestand ontvangen (te groot? zie upload_max_filesize)'], 400);
        $f = $_FILES['file'];
        if ($f['error'] !== UPLOAD_ERR_OK) out(['error' => 'Uploadfout code ' . $f['error'] . ' (bestand te groot?)'], 400);
        $ext = strtolower(pathinfo($f['name'], PATHINFO_EXTENSION));
        if (!in_array($ext, ALLOWED, true)) out(['error' => 'Bestandstype niet toegestaan: ' . $ext], 400);
        $duration = (float) ($_POST['duration'] ?? 0);
        if ($duration <= 0) out(['error' => 'Kon de lengte van het bestand niet bepalen'], 400);

        if (!is_dir(UPLOAD_DIR)) mkdir(UPLOAD_DIR, 0755, true);
        $id   = bin2hex(random_bytes(6));
        $name = $id . '.' . $ext;
        if (!move_uploaded_file($f['tmp_name'], UPLOAD_DIR . $name)) out(['error' => 'Opslaan mislukt (schrijfrechten uploads/?)'], 500);

        $title = trim((string) ($_POST['title'] ?? '')) ?: pathinfo($f['name'], PATHINFO_FILENAME);
        $d = load_data();
        $track = ['id' => $id, 'file' => 'uploads/' . $name, 'title' => tb_cut($title, 200), 'duration' => round($duration, 3)];
        $d['library'][] = $track;
        save_data($d);
        out(['ok' => true, 'track' => $track]);

    case 'save': // weekplanning opslaan
        $d   = load_data();
        $ids = array_column($d['library'], 'id');
        foreach (DAYS as $k) {
            $list = $body['days'][$k] ?? [];
            $d['days'][$k] = array_values(array_filter((array) $list, function ($x) use ($ids) { return in_array($x, $ids, true); }));
        }
        save_data($d);
        out(['ok' => true]);

    case 'rename':
        $d = load_data();
        foreach ($d['library'] as &$t) {
            if ($t['id'] === ($body['id'] ?? '')) $t['title'] = tb_cut(trim((string) $body["title"]), 200);
        }
        unset($t);
        save_data($d);
        out(['ok' => true]);

    case 'delete':
        $id = (string) ($body['id'] ?? '');
        $d  = load_data();
        foreach ($d['library'] as $i => $t) {
            if ($t['id'] === $id) {
                $path = __DIR__ . '/' . $t['file'];
                if (is_file($path)) unlink($path);
                array_splice($d['library'], $i, 1);
                break;
            }
        }
        foreach (DAYS as $k) $d['days'][$k] = array_values(array_filter($d['days'][$k], function ($x) use ($id) { return $x !== $id; }));
        save_data($d);
        out(['ok' => true]);

    default:
        out(['error' => 'Onbekende actie'], 400);
}
