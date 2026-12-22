<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('performance_appraisals')) {
            Schema::create('performance_appraisals', function (Blueprint $table): void {
                $table->id();
                $table->foreignId('owner_id')->constrained('users')->cascadeOnDelete();
                $table->unsignedSmallInteger('year');
                $table->longText('kpi_self_scores')->nullable();
                $table->longText('extra_self_scores')->nullable();
                $table->longText('competencies')->nullable();
                $table->decimal('kpi_self_total', 8, 2)->nullable();
                $table->decimal('kpi_supervisor_total', 8, 2)->nullable();
                $table->decimal('competency_self_total', 6, 2)->nullable();
                $table->decimal('competency_supervisor_total', 6, 2)->nullable();
                $table->decimal('final_self_score', 8, 2)->nullable();
                $table->decimal('final_supervisor_score', 8, 2)->nullable();
                $table->string('final_grade', 40)->nullable();
                $table->text('training_employee')->nullable();
                $table->text('training_supervisor')->nullable();
                $table->text('transfer_employee')->nullable();
                $table->text('transfer_supervisor')->nullable();
                $table->text('appraisee_comment')->nullable();
                $table->string('appraisee_agreed', 20)->nullable();
                $table->string('status', 30)->default('draft');
                $table->timestamp('self_submitted_at')->nullable();
                $table->timestamp('reviewed_at')->nullable();
                $table->foreignId('reviewed_by')->nullable()->constrained('users')->noActionOnDelete();
                $table->foreignId('updated_by')->nullable()->constrained('users')->noActionOnDelete();
                $table->timestamps();

                $table->unique(['owner_id', 'year']);
                $table->index(['year', 'status']);
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('performance_appraisals');
    }
};
