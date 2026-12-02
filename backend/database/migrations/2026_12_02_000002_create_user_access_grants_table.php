<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('user_access_grants')) {
            Schema::create('user_access_grants', function (Blueprint $table): void {
                $table->id();
                $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
                $table->string('access_key', 50);
                $table->boolean('allowed')->default(true);
                $table->foreignId('updated_by')->nullable()->constrained('users')->noActionOnDelete();
                $table->timestamps();
                $table->unique(['user_id', 'access_key']);
                $table->index(['access_key', 'allowed']);
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('user_access_grants');
    }
};
