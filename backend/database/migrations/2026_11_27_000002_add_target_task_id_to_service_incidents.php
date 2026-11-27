<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('service_incidents', function (Blueprint $table): void {
            $table->foreignId('target_task_id')
                ->nullable()
                ->after('work_assignment_id')
                ->constrained('delivery_tasks')
                ->noActionOnDelete();
            $table->index(['work_assignment_id', 'target_task_id', 'status'], 'service_incidents_assignment_task_status_idx');
        });
    }

    public function down(): void
    {
        Schema::table('service_incidents', function (Blueprint $table): void {
            $table->dropIndex('service_incidents_assignment_task_status_idx');
            $table->dropConstrainedForeignId('target_task_id');
        });
    }
};
