<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('delivery_tasks', function (Blueprint $table): void {
            $table->index(['is_active', 'assignee_id'], 'delivery_tasks_active_assignee_idx');
            $table->index(['is_active', 'reviewer_id'], 'delivery_tasks_active_reviewer_idx');
            $table->index(['parent_task_id', 'is_active'], 'delivery_tasks_parent_active_idx');
        });

        Schema::table('task_submissions', function (Blueprint $table): void {
            $table->index(['task_id', 'id'], 'task_submissions_task_id_idx');
        });

        Schema::table('work_assignments', function (Blueprint $table): void {
            $table->index(['assignee_id'], 'work_assignments_assignee_idx');
            $table->index(['owner_id'], 'work_assignments_owner_idx');
            $table->index(['delegation_id'], 'work_assignments_delegation_idx');
        });

        Schema::table('kpi_delegations', function (Blueprint $table): void {
            $table->index(['assignee_id'], 'kpi_delegations_assignee_idx');
            $table->index(['owner_id'], 'kpi_delegations_owner_idx');
        });

        Schema::table('kpi_handoffs', function (Blueprint $table): void {
            $table->index(['assignee_id'], 'kpi_handoffs_assignee_idx');
        });

        Schema::table('kpi_handoff_activities', function (Blueprint $table): void {
            $table->index(['handoff_id'], 'kpi_handoff_activities_handoff_idx');
        });

        Schema::table('department_memberships', function (Blueprint $table): void {
            $table->index(['department_id', 'responsibility'], 'dept_memberships_dept_resp_idx');
        });

        Schema::table('reporting_relationships', function (Blueprint $table): void {
            $table->index(['manager_id', 'department_id'], 'reporting_rel_manager_dept_idx');
            $table->index(['user_id', 'department_id'], 'reporting_rel_user_dept_idx');
        });

        Schema::table('evidence_attachments', function (Blueprint $table): void {
            $table->index(['uploaded_by'], 'evidence_attachments_uploaded_by_idx');
        });

        Schema::table('extra_work_tasks', function (Blueprint $table): void {
            $table->index(['assignment_id', 'is_active'], 'extra_work_tasks_asgn_active_idx');
        });

        Schema::table('extra_work_submissions', function (Blueprint $table): void {
            $table->index(['task_id', 'id'], 'extra_work_subs_task_id_idx');
        });
    }

    public function down(): void
    {
        Schema::table('extra_work_submissions', fn (Blueprint $table) => $table->dropIndex('extra_work_subs_task_id_idx'));
        Schema::table('extra_work_tasks', fn (Blueprint $table) => $table->dropIndex('extra_work_tasks_asgn_active_idx'));
        Schema::table('evidence_attachments', fn (Blueprint $table) => $table->dropIndex('evidence_attachments_uploaded_by_idx'));
        Schema::table('reporting_relationships', function (Blueprint $table): void {
            $table->dropIndex('reporting_rel_manager_dept_idx');
            $table->dropIndex('reporting_rel_user_dept_idx');
        });
        Schema::table('department_memberships', fn (Blueprint $table) => $table->dropIndex('dept_memberships_dept_resp_idx'));
        Schema::table('kpi_handoff_activities', fn (Blueprint $table) => $table->dropIndex('kpi_handoff_activities_handoff_idx'));
        Schema::table('kpi_handoffs', fn (Blueprint $table) => $table->dropIndex('kpi_handoffs_assignee_idx'));
        Schema::table('kpi_delegations', function (Blueprint $table): void {
            $table->dropIndex('kpi_delegations_assignee_idx');
            $table->dropIndex('kpi_delegations_owner_idx');
        });
        Schema::table('work_assignments', function (Blueprint $table): void {
            $table->dropIndex('work_assignments_assignee_idx');
            $table->dropIndex('work_assignments_owner_idx');
            $table->dropIndex('work_assignments_delegation_idx');
        });
        Schema::table('task_submissions', fn (Blueprint $table) => $table->dropIndex('task_submissions_task_id_idx'));
        Schema::table('delivery_tasks', function (Blueprint $table): void {
            $table->dropIndex('delivery_tasks_active_assignee_idx');
            $table->dropIndex('delivery_tasks_active_reviewer_idx');
            $table->dropIndex('delivery_tasks_parent_active_idx');
        });
    }
};
