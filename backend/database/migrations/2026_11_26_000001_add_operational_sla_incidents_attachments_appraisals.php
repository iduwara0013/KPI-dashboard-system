<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('performance_plan_items', function (Blueprint $table): void {
            $table->string('execution_mode', 20)->default('delivery');
            $table->unsignedInteger('sla_hours')->nullable();
        });

        Schema::table('task_submissions', function (Blueprint $table): void {
            $table->decimal('approved_score', 5, 2)->nullable();
        });

        Schema::create('service_incidents', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('reported_by')->constrained('users')->noActionOnDelete();
            $table->foreignId('affected_department_id')->constrained('departments')->noActionOnDelete();
            $table->foreignId('responsible_department_id')->constrained('departments')->noActionOnDelete();
            $table->foreignId('work_assignment_id')->nullable()->constrained('work_assignments')->noActionOnDelete();
            $table->foreignId('responsible_user_id')->nullable()->constrained('users')->noActionOnDelete();
            $table->foreignId('blocked_task_id')->nullable()->constrained('delivery_tasks')->noActionOnDelete();
            $table->string('kind', 20)->default('incident');
            $table->string('title', 300);
            $table->text('description');
            $table->string('severity', 20)->default('high');
            $table->string('status', 20)->default('open');
            $table->timestamp('started_at');
            $table->timestamp('resolved_at')->nullable();
            $table->text('resolution_note')->nullable();
            $table->foreignId('resolved_by')->nullable()->constrained('users')->noActionOnDelete();
            $table->decimal('deduction_pct', 5, 2)->default(0);
            $table->text('deduction_reason')->nullable();
            $table->foreignId('decided_by')->nullable()->constrained('users')->noActionOnDelete();
            $table->timestamp('decided_at')->nullable();
            $table->unsignedSmallInteger('year');
            $table->unsignedInteger('version')->default(1);
            $table->timestamps();
            $table->index(['responsible_department_id', 'year']);
            $table->index(['work_assignment_id', 'status']);
        });

        Schema::create('evidence_attachments', function (Blueprint $table): void {
            $table->id();
            $table->string('attachable_type', 40);
            $table->unsignedBigInteger('attachable_id');
            $table->foreignId('uploaded_by')->constrained('users')->noActionOnDelete();
            $table->string('original_name', 255);
            $table->string('stored_path', 500);
            $table->string('mime_type', 100);
            $table->unsignedBigInteger('size_bytes');
            $table->timestamp('created_at')->useCurrent();
            $table->index(['attachable_type', 'attachable_id']);
        });

        Schema::create('appraisal_snapshots', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('department_id')->constrained('departments')->noActionOnDelete();
            $table->unsignedSmallInteger('year');
            $table->string('period_code', 20);
            $table->string('period_label', 60);
            $table->foreignId('frozen_by')->constrained('users')->noActionOnDelete();
            $table->string('note', 1000)->nullable();
            $table->longText('snapshot');
            $table->timestamp('frozen_at');
            $table->unique(['department_id', 'year', 'period_code'], 'appraisal_snapshot_unique');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('appraisal_snapshots');
        Schema::dropIfExists('evidence_attachments');
        Schema::dropIfExists('service_incidents');
        Schema::table('task_submissions', fn (Blueprint $table) => $table->dropColumn('approved_score'));
        Schema::table('performance_plan_items', fn (Blueprint $table) => $table->dropColumn(['execution_mode', 'sla_hours']));
    }
};
