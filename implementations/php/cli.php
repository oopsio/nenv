#!/usr/bin/env php
<?php
require __DIR__ . '/src/Nenv.php';
$cmd = $argv[1] ?? '';
$file = $argv[2] ?? '.env';
if ($cmd === 'load') echo json_encode(Nenv\load($file, '.', false), JSON_PRETTY_PRINT) . PHP_EOL;
elseif ($cmd === 'parse') echo json_encode(Nenv\parse(file_get_contents($file), $file), JSON_PRETTY_PRINT) . PHP_EOL;
elseif ($cmd === 'eval') echo json_encode(Nenv\evaluate(Nenv\parse(file_get_contents($file), $file), [], ['cwd'=>'.']), JSON_PRETTY_PRINT) . PHP_EOL;
else echo "nenv load|parse|eval [file]\n";
