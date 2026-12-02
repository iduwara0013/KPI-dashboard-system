<?php

namespace App\Http\Controllers;

use App\Support\UserAccessMatrix;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

class TvDisplayController extends Controller
{
    public function workspace(Request $request): JsonResponse
    {
        $user = $request->user();
        abort_unless($user?->is_active, 403);
        $explicitTvGrant = UserAccessMatrix::can($user, 'tv_display');
        $md = $user->system_role === 'md' || ($user->system_role === 'super_admin' && $explicitTvGrant);
        $memberships = DB::table('department_memberships')
            ->where('user_id', $user->id)
            ->when(! $explicitTvGrant, fn ($query) => $query->whereIn('responsibility', ['hof', 'manager']))
            ->get();
        $departments = DB::table('departments')->where('is_active', true)
            ->when(! $md, fn ($query) => $query->whereIn('id', $memberships->pluck('department_id')))
            ->orderBy('name')->get(['id', 'name', 'code']);
        abort_unless($md || ($explicitTvGrant && $departments->isNotEmpty()), 403, 'TV display is available to authorized MD, HOF, manager and granted accounts.');
        $data = $request->validate(['year' => ['nullable', 'integer', 'between:2000,2100'], 'department' => ['nullable', 'integer']]);
        $year = (int) ($data['year'] ?? now('Asia/Colombo')->year);
        if (isset($data['department'])) {
            abort_unless($departments->contains('id', $data['department']), 403);
        }
        $ids = $departments->pluck('id')->all();
        $hofIds = array_values(array_intersect($ids, $memberships->where('responsibility', 'hof')->pluck('department_id')->all()));
        $managerIds = array_values(array_intersect($ids, $memberships->where('responsibility', 'manager')->pluck('department_id')->all()));
        $rows = collect(app(MdDashboardController::class)->activities($year, $md ? null : $user->id))
            ->filter(fn ($row) => in_array($row['department_id'], $md ? $ids : $hofIds))
            ->map(fn ($row) => collect($row)->only(['key', 'department_id', 'kpa', 'kpi', 'activity', 'weight', 'timeliness', 'approved', 'reported', 'due_date', 'overdue', 'pending', 'needs_review'])->all() + ['assigned' => $row['assignee'] !== null])->values();
        $managerAssignments = $this->managerAssignments($user->id, $managerIds);
        $managerWork = $this->managerWork($user->id, $managerAssignments->where('year', $year));
        $rows = $rows->merge($managerWork['rows'])->filter(fn ($row) => ! isset($data['department']) || $row['department_id'] === (int) $data['department'])->values();
        $chart = app(OrganizationChartController::class)->show($request)->getData(true);
        $managerTeam = [];
        foreach ($managerIds as $department) {
            $descendants = [$user->id];
            do {
                $count = count($descendants);
                foreach ($chart['links'] as $link) {
                    if ((int) $link['department_id'] === (int) $department && in_array($link['manager_id'], $descendants)) {
                        $descendants[] = $link['user_id'];
                    }
                }
                $descendants = array_unique($descendants);
            } while (count($descendants) !== $count);
            $managerTeam[$department] = $descendants;
        }
        $members = collect($chart['people'])->filter(fn ($person) => in_array($person['department_id'], $ids)
            && (! isset($data['department']) || (int) $person['department_id'] === (int) $data['department'])
            && ($md || in_array($person['department_id'], $hofIds)
                || in_array($person['id'], $managerTeam[$person['department_id']] ?? [])
                || $person['responsibility'] === 'hof'));

        // Include active department members not yet connected via reporting_relationships for MD/HOF or explicitly granted department views
        if ($md || $hofIds !== [] || ($explicitTvGrant && $managerIds === [])) {
            $fullDeptIds = $md ? $ids : ($hofIds !== [] ? $hofIds : $ids);
            if (isset($data['department'])) {
                $fullDeptIds = array_values(array_intersect($fullDeptIds, [(int) $data['department']]));
            }
            if ($fullDeptIds !== []) {
                $existingMemberKeys = $members->map(fn ($p) => $p['id'].':'.$p['department_id'])->flip();
                $extraMembers = DB::table('department_memberships as m')
                    ->join('users as u', 'u.id', '=', 'm.user_id')
                    ->whereIn('m.department_id', $fullDeptIds)
                    ->where('u.is_active', true)
                    ->where('u.system_role', 'member')
                    ->whereIn('m.responsibility', ['hof', 'manager', 'employee'])
                    ->get(['u.id', 'u.name', 'u.employee_number', 'u.designation', 'm.department_id', 'm.responsibility']);
                foreach ($extraMembers as $em) {
                    $k = $em->id.':'.$em->department_id;
                    if (! $existingMemberKeys->has($k)) {
                        $members->push([
                            'id' => (int) $em->id,
                            'name' => $em->name,
                            'employee_number' => $em->employee_number,
                            'designation' => $em->designation,
                            'department_id' => (int) $em->department_id,
                            'responsibility' => $em->responsibility,
                        ]);
                        $existingMemberKeys->put($k, true);
                    }
                }
            }
        }

        // Lookup employee numbers and profile photos cleanly for all members in scope
        $memberUserIds = $members->pluck('id')->map(fn ($id) => (int) $id)->unique()->values()->all();
        $userMetaById = $memberUserIds === [] ? collect() : DB::table('users')
            ->whereIn('id', $memberUserIds)
            ->get(['id', 'employee_number', 'avatar_path'])
            ->keyBy('id');

        $byKey = $rows->keyBy('key');
        $planIds = $rows->map(fn ($row) => (int) explode(':', $row['key'], 2)[0])->unique();
        $tasks = DB::table('delivery_tasks as t')->join('work_assignments as a', 'a.id', '=', 't.assignment_id')
            ->whereIn('a.plan_id', $planIds)->whereColumn('t.generation', 'a.delivery_generation')->where('t.is_active', true)
            ->whereNotExists(fn ($query) => $query->selectRaw('1')->from('delivery_tasks as child')
                ->whereColumn('child.parent_task_id', 't.id')->whereColumn('child.generation', 't.generation')->where('child.is_active', true))
            ->select('t.*', 'a.plan_id', 'a.activity_code', 'a.department_id', 'a.due_date as parent_due')->get()
            ->filter(fn ($task) => ($byKey->has($task->plan_id.':'.$task->activity_code)
                    && ! $byKey[$task->plan_id.':'.$task->activity_code]['needs_review'])
                || in_array($task->id, $managerWork['task_ids']));

        // Collect individual published plans for members in scope for this year (non-destructive, additive to legacy metrics)
        $scopedDeptIds = isset($data['department']) ? [(int) $data['department']] : $ids;
        $individualStats = $this->individualPlanStats($memberUserIds, $scopedDeptIds, $year);

        $team = $members->map(function ($person) use ($tasks, $userMetaById, $individualStats): array {
            $uid = (int) $person['id'];
            $did = (int) $person['department_id'];
            $meta = $userMetaById->get($uid);
            $owned = $tasks->filter(fn ($task) => (int) $task->assignee_id === $uid && (int) $task->department_id === $did);
            $ind = $individualStats['by_user_dept'][$uid.':'.$did] ?? null;

            $assigned = $ind ? $ind['assigned_tasks'] : $owned->count();
            $approved = $ind ? $ind['approved_tasks'] : $owned->filter(fn ($task) => app(WorkChangeController::class)->effectiveProgress($task) >= 100)->count();
            $pending = $ind ? $ind['pending_tasks'] : $owned->where('status', 'submitted')->count();
            $overdue = $ind ? $ind['overdue_tasks'] : $owned->filter(fn ($task) => app(WorkChangeController::class)->overdue($task, (object) ['due_date' => $task->parent_due]))->count();

            return [
                ...$person,
                'employee_number' => $person['employee_number'] ?? ($meta?->employee_number ?? null),
                'avatar_url' => ProfilePhotoController::url($uid, $meta?->avatar_path ?? null),
                'assigned_tasks' => $assigned,
                'approved_tasks' => $approved,
                'pending_tasks' => $pending,
                'overdue_tasks' => $overdue,
                'operational_tasks' => $ind['operational_tasks'] ?? 0,
                'delivery_tasks' => $ind['delivery_tasks'] ?? $assigned,
                'kpa_count' => $ind['kpa_count'] ?? 0,
                'live_score' => $ind ? $ind['live_score'] : null,
                'has_individual_plan' => $ind !== null,
            ];
        })->values();

        return response()->json([
            'year' => $year, 'departments' => $departments, 'activities' => $rows, 'as_of' => now()->toIso8601String(),
            'scope' => $md ? 'Published department work' : ($managerIds === [] ? 'Your published HOF responsibilities'
                : ($hofIds === [] ? 'Your assigned work and reporting team' : 'Your HOF responsibilities and assigned team work')),
            'team' => $team,
            'perspective_summary' => $individualStats['perspectives'],
            'department_stats' => $individualStats['summary'],
            'years' => DB::table('performance_plans')->when(! $md, fn ($query) => $query->where(
                fn ($scope) => $scope->where('owner_id', $user->id)
                    ->orWhereIn('id', $managerAssignments->pluck('plan_id'))
                    ->orWhere(fn ($q) => $q->whereIn('owner_id', $memberUserIds)->whereNotNull('excel_source'))
            ))
                ->whereNotNull('published_revision')->distinct()->orderByDesc('year')->pluck('year'),
        ]);
    }

    private function individualPlanStats(array $memberUserIds, array $deptIds, int $year): array
    {
        if ($memberUserIds === [] || $deptIds === []) {
            return ['by_user_dept' => [], 'perspectives' => [], 'summary' => null];
        }

        $plans = DB::table('performance_plans')
            ->whereIn('owner_id', $memberUserIds)
            ->where('year', $year)
            ->whereNotNull('published_revision')
            ->whereNotNull('excel_source')
            ->get();

        if ($plans->isEmpty()) {
            return ['by_user_dept' => [], 'perspectives' => [], 'summary' => null];
        }

        $planIds = $plans->pluck('id')->map(fn ($id) => (int) $id)->all();
        $assignments = DB::table('work_assignments')
            ->whereIn('plan_id', $planIds)
            ->whereIn('department_id', $deptIds)
            ->get();

        if ($assignments->isEmpty()) {
            return ['by_user_dept' => [], 'perspectives' => [], 'summary' => null];
        }

        $tasksByAsgn = WorkReadCache::activeTasksByAssignment();
        $delivery = app(DeliveryController::class);
        $workChange = app(WorkChangeController::class);
        $alloc = app(PersonalAllocationController::class);

        $byUserDept = [];
        $perspBuckets = [];

        foreach ($assignments as $assignment) {
            $context = $delivery->context($assignment);
            if (! $context['valid']) {
                continue;
            }
            $activity = $context['activity'];
            $deptId = (int) $assignment->department_id;
            $isOp = ($activity['execution_mode'] ?? 'delivery') === 'operational';
            $category = trim((string) ($activity['kpa_category'] ?? '')) ?: 'General';
            $kpaCode = (string) ($activity['kpa_code'] ?? '');
            $allTasks = ($tasksByAsgn->get($assignment->id) ?? collect())
                ->filter(fn ($t) => (int) $t->generation === (int) $assignment->delivery_generation)
                ->values();
            $parentIds = $allTasks->pluck('parent_task_id')->filter()->map(fn ($id) => (int) $id)->flip();
            $leafTasks = $allTasks->filter(fn ($t) => ! $parentIds->has((int) $t->id))->values();

            foreach ($leafTasks as $task) {
                $uid = (int) $task->assignee_id;
                $key = $uid.':'.$deptId;
                if (! isset($byUserDept[$key])) {
                    $byUserDept[$key] = [
                        'user_id' => $uid,
                        'department_id' => $deptId,
                        'assigned_tasks' => 0,
                        'approved_tasks' => 0,
                        'pending_tasks' => 0,
                        'overdue_tasks' => 0,
                        'operational_tasks' => 0,
                        'delivery_tasks' => 0,
                        'kpa_set' => [],
                    ];
                }
                $progress = $workChange->effectiveProgress($task);
                $byUserDept[$key]['assigned_tasks']++;
                if ($isOp) {
                    $byUserDept[$key]['operational_tasks']++;
                } else {
                    $byUserDept[$key]['delivery_tasks']++;
                }
                if ($progress >= 100.0) {
                    $byUserDept[$key]['approved_tasks']++;
                }
                if ($task->status === 'submitted') {
                    $byUserDept[$key]['pending_tasks']++;
                }
                if ($workChange->overdue($task, $assignment)) {
                    $byUserDept[$key]['overdue_tasks']++;
                }
                if ($kpaCode !== '') {
                    $byUserDept[$key]['kpa_set'][$kpaCode] = true;
                }

                // Perspective aggregation (normalized label)
                $normCat = match (true) {
                    str_contains(mb_strtolower($category), 'financ') => 'Finance',
                    str_contains(mb_strtolower($category), 'custom') || str_contains(mb_strtolower($category), 'stake') => 'Customer',
                    str_contains(mb_strtolower($category), 'internal') || str_contains(mb_strtolower($category), 'process') => 'Internal Processes',
                    str_contains(mb_strtolower($category), 'learn') || str_contains(mb_strtolower($category), 'growth') => 'Learning & Growth',
                    default => $category,
                };
                if (! isset($perspBuckets[$normCat])) {
                    $perspBuckets[$normCat] = ['label' => $normCat, 'weight_sum' => 0.0, 'weighted_progress' => 0.0, 'tasks' => 0, 'approved' => 0];
                }
                $w = max(0.0001, (float) ($activity['personal_weight'] ?? 0) * (float) $task->weight);
                $perspBuckets[$normCat]['weight_sum'] += $w;
                $perspBuckets[$normCat]['weighted_progress'] += $w * $progress;
                $perspBuckets[$normCat]['tasks']++;
                if ($progress >= 100.0) {
                    $perspBuckets[$normCat]['approved']++;
                }
            }
        }

        $scoreSum = 0.0;
        $scoreCount = 0;
        $totalTasks = 0;
        $totalOp = 0;
        $totalDel = 0;
        $totalApproved = 0;
        $totalPending = 0;
        $totalOverdue = 0;

        foreach ($byUserDept as $key => &$entry) {
            $live = $alloc->liveScore($entry['user_id'], $year);
            $entry['live_score'] = $live['current'] ? round((float) $live['confirmed_completion'], 2) : 0.0;
            $entry['kpa_count'] = count($entry['kpa_set']);
            unset($entry['kpa_set']);
            $scoreSum += $entry['live_score'];
            $scoreCount++;
            $totalTasks += $entry['assigned_tasks'];
            $totalOp += $entry['operational_tasks'];
            $totalDel += $entry['delivery_tasks'];
            $totalApproved += $entry['approved_tasks'];
            $totalPending += $entry['pending_tasks'];
            $totalOverdue += $entry['overdue_tasks'];
        }
        unset($entry);

        $order = ['Finance' => 1, 'Customer' => 2, 'Internal Processes' => 3, 'Learning & Growth' => 4];
        $perspectives = array_values(array_map(fn (array $b): array => [
            'label' => $b['label'],
            'score' => $b['weight_sum'] > 0 ? round($b['weighted_progress'] / $b['weight_sum'], 1) : 0.0,
            'tasks' => $b['tasks'],
            'approved' => $b['approved'],
        ], $perspBuckets));
        usort($perspectives, fn (array $a, array $b): int => ($order[$a['label']] ?? 99) <=> ($order[$b['label']] ?? 99));

        return [
            'by_user_dept' => $byUserDept,
            'perspectives' => $perspectives,
            'summary' => $scoreCount > 0 ? [
                'active_plans' => $scoreCount,
                'avg_score' => round($scoreSum / $scoreCount, 2),
                'total_tasks' => $totalTasks,
                'operational_tasks' => $totalOp,
                'delivery_tasks' => $totalDel,
                'approved_tasks' => $totalApproved,
                'pending_reviews' => $totalPending,
                'overdue_tasks' => $totalOverdue,
            ] : null,
        ];
    }

    private function managerAssignments(int $user, array $departments): Collection
    {
        return DB::table('work_assignments as a')->join('performance_plans as p', 'p.id', '=', 'a.plan_id')
            ->whereIn('a.department_id', $departments)->whereNotNull('p.published_revision')
            ->where(fn ($query) => $query->where('a.assignee_id', $user)->orWhereExists(
                fn ($tasks) => $tasks->selectRaw('1')->from('delivery_tasks as t')
                    ->whereColumn('t.assignment_id', 'a.id')->whereColumn('t.generation', 'a.delivery_generation')
                    ->where('t.assignee_id', $user)->where('t.is_active', true)
            ))->orderBy('a.id')->get(['a.*', 'p.year']);
    }

    private function managerWork(int $user, Collection $assignments): array
    {
        $rows = [];
        $taskIds = [];
        foreach ($assignments as $assignment) {
            $context = app(DeliveryController::class)->context($assignment);
            $activity = $context['activity'];
            if (! $activity) {
                continue;
            }
            $tasks = (WorkReadCache::activeTasksByAssignment()->get($assignment->id) ?? collect())
                ->filter(fn ($t) => (int) $t->generation === (int) $assignment->delivery_generation)
                ->sortBy('id')
                ->keyBy('id');
            $branches = (int) $assignment->assignee_id === $user ? collect([null]) : $tasks->where('assignee_id', $user);
            foreach ($branches as $branch) {
                $weight = $activity['personal_weight'];
                $ancestor = $branch;
                $duplicate = false;
                while ($ancestor) {
                    $weight *= (float) $ancestor->weight;
                    $parent = $ancestor->parent_task_id ? $tasks->get($ancestor->parent_task_id) : null;
                    if ($parent && ((int) $parent->id >= (int) $ancestor->id || (int) $parent->assignee_id === $user)) {
                        $duplicate = true;
                        break;
                    }
                    $ancestor = $parent;
                }
                if ($duplicate) {
                    continue;
                }
                $branchIds = $branch ? [$branch->id] : $tasks->keys()->all();
                foreach ($tasks as $task) {
                    if (in_array($task->parent_task_id, $branchIds)) {
                        $branchIds[] = $task->id;
                    }
                }
                $scoped = $tasks->whereIn('id', $branchIds);
                $ready = $branch !== null || ($scoped->isNotEmpty() && abs($scoped->whereNull('parent_task_id')->sum('weight') - 1) < 0.00005);
                $confirmed = $context['valid'] && $ready ? ($branch ? app(WorkChangeController::class)->effectiveProgress($branch) : (float) $assignment->confirmed_progress) : 0;
                $due = $branch?->due_date ?? $assignment->due_date ?? $activity['due_date'];
                $due = $due ? substr((string) $due, 0, 10) : null;
                $rows[] = [
                    'key' => $assignment->plan_id.':'.$assignment->activity_code.($branch ? ':task-'.$branch->id : ''),
                    'department_id' => (int) $assignment->department_id, 'kpa' => $activity['kpa_title'],
                    'kpi' => $activity['kpi_title'], 'activity' => $branch?->title ?? $activity['activity'],
                    'weight' => $weight, 'approved' => $confirmed,
                    'timeliness' => $context['valid'] && $ready ? ($branch ? (app(TimelinessController::class)->forAssignment($assignment)['tasks'][$branch->id] ?? null) : app(TimelinessController::class)->forAssignment($assignment)['summary']) : null,
                    'reported' => $branch ? app(WorkChangeController::class)->effectiveProgress($branch, 'reported_progress') : (float) $assignment->reported_progress,
                    'due_date' => $due, 'overdue' => $context['valid'] && $ready ? $scoped->filter(fn ($task) => ! $tasks->contains('parent_task_id', $task->id))->contains(fn ($task) => app(WorkChangeController::class)->overdue($task, $assignment)) : ($confirmed < 100 && $due && $due < now('Asia/Colombo')->toDateString()),
                    'pending' => $context['valid'] && $ready ? $scoped->where('status', 'submitted')->count() : 0,
                    'needs_review' => ! $context['valid'] || ($scoped->isNotEmpty() && ! $ready), 'assigned' => true,
                ];
                if ($context['valid'] && $ready) {
                    $taskIds = [...$taskIds, ...$branchIds];
                }
            }
        }

        return ['rows' => $rows, 'task_ids' => array_unique($taskIds)];
    }
}
