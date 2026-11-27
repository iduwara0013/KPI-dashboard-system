<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('source_documents', function (Blueprint $table) {
            $table->id();
            $table->foreignId('plan_id')->constrained('performance_plans')->noActionOnDelete();
            $table->foreignId('department_id')->constrained('departments')->noActionOnDelete();
            $table->unsignedSmallInteger('year');
            $table->string('balance_scorecard', 100)->default('General');
            $table->string('kpa_code', 64);
            $table->string('kpa_title', 500);
            $table->string('kpi_code', 64);
            $table->string('kpi_title', 1000);
            $table->string('activity_code', 64);
            $table->string('activity_title', 1000);
            $table->foreignId('work_assignment_id')->nullable()->constrained('work_assignments')->noActionOnDelete();
            $table->foreignId('task_id')->nullable()->constrained('delivery_tasks')->noActionOnDelete();
            $table->foreignId('owner_user_id')->constrained('users')->noActionOnDelete();
            $table->foreignId('uploaded_by')->constrained('users')->noActionOnDelete();
            $table->string('document_label', 255);
            $table->string('note', 1000)->nullable();
            $table->string('original_name', 255);
            $table->string('stored_path', 500);
            $table->string('mime_type', 150);
            $table->unsignedBigInteger('size_bytes');
            $table->timestamps();

            $table->index(['owner_user_id', 'year']);
            $table->index(['department_id', 'year']);
            $table->index(['work_assignment_id']);
            $table->index(['task_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('source_documents');
    }
};
