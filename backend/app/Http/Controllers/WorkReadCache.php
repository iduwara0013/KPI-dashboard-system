<?php

namespace App\Http\Controllers;

use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

class WorkReadCache
{
    public static function remember(string $key, callable $read): mixed
    {
        $request = request();
        if (! $request->isMethod('GET')) {
            return $read();
        }
        $key = 'work-read.'.$key;
        if (! $request->attributes->has($key)) {
            $request->attributes->set($key, $read());
        }

        return $request->attributes->get($key);
    }

    /** Load all department_memberships with active user/department flags once per GET request. */
    public static function allMemberships(): Collection
    {
        return self::remember('shared:all-memberships', fn () => DB::table('department_memberships as m')
            ->join('users as u', 'u.id', '=', 'm.user_id')
            ->join('departments as d', 'd.id', '=', 'm.department_id')
            ->get([
                'm.user_id',
                'm.department_id',
                'm.responsibility',
                'u.is_active as user_active',
                'u.system_role',
                'd.is_active as dept_active',
            ])
            ->keyBy(fn ($row) => ((int) $row->user_id).':'.((int) $row->department_id)));
    }

    public static function hasActiveRole(int $userId, int $departmentId, string $role): bool
    {
        $row = self::allMemberships()->get($userId.':'.$departmentId);

        return $row !== null
            && (bool) $row->user_active
            && $row->system_role === 'member'
            && (bool) $row->dept_active
            && $row->responsibility === $role;
    }

    public static function isActiveMember(int $userId, int $departmentId): bool
    {
        $row = self::allMemberships()->get($userId.':'.$departmentId);

        return $row !== null
            && (bool) $row->user_active
            && $row->system_role === 'member'
            && (bool) $row->dept_active
            && in_array($row->responsibility, ['hof', 'manager', 'employee'], true);
    }

    /** Load all reporting_relationships once per GET request, indexed for O(1) edge checks and BFS. */
    public static function reportingEdges(): Collection
    {
        return self::remember('shared:reporting-edges', fn () => DB::table('reporting_relationships')
            ->get(['user_id', 'manager_id', 'department_id']));
    }

    public static function reportingEdgeSet(): array
    {
        return self::remember('shared:reporting-edge-set', function (): array {
            $set = [];
            foreach (self::reportingEdges() as $edge) {
                $set[((int) $edge->user_id).':'.((int) $edge->manager_id).':'.((int) $edge->department_id)] = true;
            }

            return $set;
        });
    }

    public static function reports(int $userId, int $managerId, int $departmentId): bool
    {
        return isset(self::reportingEdgeSet()[$userId.':'.$managerId.':'.$departmentId]);
    }

    /** Load all active delivery_tasks once per GET request, grouped by assignment_id (ordered by id desc). */
    public static function activeTasksByAssignment(): Collection
    {
        return self::remember('shared:active-tasks-by-asgn', fn () => DB::table('delivery_tasks')
            ->where('is_active', true)
            ->orderByDesc('id')
            ->get()
            ->groupBy('assignment_id'));
    }

    /** Load all active delivery_tasks once per GET request, keyed by task id. */
    public static function activeTasksById(): Collection
    {
        return self::remember('shared:active-tasks-by-id', fn () => self::activeTasksByAssignment()
            ->flatten(1)
            ->keyBy('id'));
    }

    /** Load all task_submissions once per GET request, grouped by task_id (ordered by id desc). */
    public static function submissionsByTask(): Collection
    {
        return self::remember('shared:submissions-by-task', fn () => DB::table('task_submissions')
            ->orderByDesc('id')
            ->get()
            ->groupBy('task_id'));
    }

    /** Load all assignment_co_owners once per GET request, grouped by work_assignment_id. */
    public static function assignmentCoOwners(): Collection
    {
        return self::remember('shared:assignment-co-owners', fn () => DB::table('assignment_co_owners')
            ->orderBy('id')
            ->get());
    }

    /** Load all kpi_alignments once per GET request. */
    public static function allKpiAlignments(): Collection
    {
        return self::remember('shared:kpi-alignments', fn () => DB::table('kpi_alignments')
            ->orderBy('id')
            ->get());
    }

    /** Group kpi_alignments by parent "{plan_id}:{kpi_code}". */
    public static function kpiAlignmentsByParent(): Collection
    {
        return self::remember('shared:kpi-alignments-by-parent', fn () => self::allKpiAlignments()
            ->groupBy(fn ($row) => ((int) $row->parent_plan_id).':'.$row->parent_kpi_code));
    }

    /** Group kpi_alignments by child "{plan_id}:{kpi_code}". */
    public static function kpiAlignmentsByChild(): Collection
    {
        return self::remember('shared:kpi-alignments-by-child', fn () => self::allKpiAlignments()
            ->groupBy(fn ($row) => ((int) $row->child_plan_id).':'.$row->child_kpi_code));
    }

    /** Load all published performance_plans keyed by id once per GET request. */
    public static function publishedPlansById(): Collection
    {
        return self::remember('shared:published-plans-by-id', fn () => DB::table('performance_plans')
            ->whereNotNull('published_revision')
            ->get()
            ->keyBy('id'));
    }
}
