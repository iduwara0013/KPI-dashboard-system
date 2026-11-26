<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('performance_plan_items', function (Blueprint $table): void {
            $table->string('source_document', 1000)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('performance_plan_items', function (Blueprint $table): void {
            $table->dropColumn('source_document');
        });
    }
};
