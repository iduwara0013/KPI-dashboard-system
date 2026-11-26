<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('assignment_co_owners', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('work_assignment_id')->constrained('work_assignments')->noActionOnDelete();
            $table->foreignId('task_id')->nullable()->constrained('delivery_tasks')->noActionOnDelete();
            $table->string('scope', 20)->default('assignment'); // assignment | task
            $table->foreignId('user_id')->constrained('users')->noActionOnDelete();
            $table->string('recipient_role', 20)->default('employee'); // own | manager | employee
            $table->timestamps();
            $table->unique(['work_assignment_id', 'scope', 'user_id'], 'assignment_co_owner_unique');
            $table->index(['user_id', 'scope'], 'assignment_co_owner_user_idx');
            $table->index('task_id', 'assignment_co_owner_task_idx');
        });

        Schema::create('kpi_delegation_co_owners', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('kpi_delegation_id')->constrained('kpi_delegations')->noActionOnDelete();
            $table->foreignId('user_id')->constrained('users')->noActionOnDelete();
            $table->string('recipient_role', 20)->default('manager');
            $table->timestamps();
            $table->unique(['kpi_delegation_id', 'user_id'], 'kpi_delegation_co_owner_unique');
            $table->index('user_id', 'kpi_delegation_co_owner_user_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('kpi_delegation_co_owners');
        Schema::dropIfExists('assignment_co_owners');
    }
};
