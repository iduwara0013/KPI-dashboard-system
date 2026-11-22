<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('delivery_tasks', function (Blueprint $table): void {
            $table->decimal('work_points', 12, 4)->nullable();
        });
        Schema::create('delivery_work_periods', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('assignment_id')->constrained('work_assignments')->noActionOnDelete();
            $table->unsignedInteger('generation');
            $table->unsignedBigInteger('branch_key')->default(0);
            $table->string('period', 7);
            $table->foreignId('closed_by')->constrained('users')->noActionOnDelete();
            $table->longText('snapshot');
            $table->timestamp('closed_at');
            $table->unique(['assignment_id', 'generation', 'branch_key', 'period'], 'delivery_work_period_unique');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('delivery_work_periods');
        Schema::table('delivery_tasks', fn (Blueprint $table) => $table->dropColumn('work_points'));
    }
};
