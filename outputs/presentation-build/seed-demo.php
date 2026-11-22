<?php

require __DIR__.'/../../backend/vendor/autoload.php';
$app = require __DIR__.'/../../backend/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
if (config('database.default') !== 'sqlite' || basename(config('database.connections.sqlite.database')) !== 'cpstl-presentation-demo.sqlite' || DB::table('users')->exists()) {
    throw new RuntimeException('Only the empty presentation demo database is allowed.');
}
$read = fn ($name) => json_decode(file_get_contents(__DIR__.'/'.$name.'.json'), true, 512, JSON_THROW_ON_ERROR);
$password = Hash::make('Demo-Only-2026!');
foreach ($read('people') as $person) {
    DB::table('users')->insert([...$person, 'email' => 'demo-'.$person['id'].'@presentation.test', 'password' => $password, 'created_at' => now(), 'updated_at' => now()]);
}
foreach ($read('departments') as $department) {
    DB::table('departments')->insert([...$department, 'is_active' => true, 'created_at' => now(), 'updated_at' => now()]);
}
foreach ($read('memberships') as $membership) {
    DB::table('department_memberships')->insert([...$membership, 'created_at' => now(), 'updated_at' => now()]);
}
foreach ($read('reporting') as $link) {
    DB::table('reporting_relationships')->insert([...$link, 'created_at' => now(), 'updated_at' => now()]);
}
echo 'Presentation-only users and reporting structure are ready.'.PHP_EOL;
