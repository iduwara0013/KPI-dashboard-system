<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('kpi_alignments', function (Blueprint $table): void {
            $table->id();
            $table->unsignedSmallInteger('year');
            $table->foreignId('department_id')->constrained('departments')->noActionOnDelete();
            $table->foreignId('parent_plan_id')->constrained('performance_plans')->noActionOnDelete();
            $table->string('parent_kpi_code', 64);
            $table->foreignId('child_plan_id')->constrained('performance_plans')->noActionOnDelete();
            $table->string('child_kpi_code', 64);
            $table->decimal('weight', 6, 4);
            $table->decimal('parent_own_weight', 6, 4)->default(0);
            $table->foreignId('created_by')->constrained('users')->noActionOnDelete();
            $table->timestamps();

            $table->unique(
                ['parent_plan_id', 'parent_kpi_code', 'child_plan_id', 'child_kpi_code'],
                'kpi_alignments_unique_link'
            );
            $table->index(['parent_plan_id', 'parent_kpi_code'], 'kpi_alignments_parent_idx');
            $table->index(['child_plan_id', 'child_kpi_code'], 'kpi_alignments_child_idx');
            $table->index(['department_id', 'year'], 'kpi_alignments_dept_year_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('kpi_alignments');
    }
};
