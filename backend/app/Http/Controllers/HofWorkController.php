<?php

namespace App\Http\Controllers;

use App\Http\Middleware\RequirePlanningAccess;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class HofWorkController extends Controller
{
    private function departments(Request $request): array
    {
        abort_unless($request->user()?->is_active && $request->user()->system_role === 'member', 403, 'An active HOF account is required.');
        $ids = DB::table('department_memberships')->join('departments', 'departments.id', '=', 'department_memberships.department_id')
            ->where('user_id', $request->user()->id)->where('responsibility', 'hof')->where('departments.is_active', true)
            ->pluck('department_id')->map(fn ($id) => (int) $id)->all();
        abort_if($ids === [], 403, 'An active HOF department assignment is required.');

        return $ids;
    }

    private function managers(int $owner, array $departments): array
    {
        sort($departments);

        return WorkReadCache::remember('hof-managers:'.$owner.':'.implode(',', $departments), fn () => DB::table('reporting_relationships as r')
            ->join('department_memberships as m', function ($join): void {
                $join->on('m.user_id', '=', 'r.user_id')->on('m.department_id', '=', 'r.department_id');
            })->join('users as u', 'u.id', '=', 'r.user_id')
            ->where('r.manager_id', $owner)->whereIn('r.department_id', $departments)
            ->where('m.responsibility', 'manager')->where('u.is_active', true)->where('u.system_role', 'member')
            ->orderBy('u.name')->get(['u.id', 'u.name', 'u.designation', 'u.employee_number', 'u.avatar_path', 'r.department_id'])
            ->map(function ($row) {
                $row->avatar_url = ProfilePhotoController::url((int) $row->id, $row->avatar_path);
                unset($row->avatar_path);

                return $row;
            })->toArray());
    }

    public function recipientRole(int $owner, int $recipient, int $department): ?string
    {
        if ($owner === $recipient) {
            return 'own';
        }

        return WorkReadCache::remember('recipient-role:'.$owner.':'.$recipient.':'.$department, function () use ($owner, $recipient, $department): ?string {
            if (collect($this->managers($owner, [$department]))->contains(fn ($manager) => (int) $manager->id === $recipient)) {
                return 'manager';
            }

            return collect($this->employees($owner, [$department]))->contains(fn ($employee) => (int) $employee->id === $recipient) ? 'employee' : null;
        });
    }

    public function employees(int $owner, array $departments): array
    {
        sort($departments);

        return WorkReadCache::remember('hof-employees:'.$owner.':'.implode(',', $departments), function () use ($owner, $departments): array {
            $members = DB::table('department_memberships as m')->join('users as u', 'u.id', '=', 'm.user_id')
                ->whereIn('m.department_id', $departments)->where('u.is_active', true)->where('u.system_role', 'member')
                ->get(['u.id', 'u.name', 'u.designation', 'u.employee_number', 'u.avatar_path', 'm.department_id', 'm.responsibility'])
                ->map(function ($row) {
                    $row->avatar_url = ProfilePhotoController::url((int) $row->id, $row->avatar_path);
                    unset($row->avatar_path);

                    return $row;
                });
            $edges = DB::table('reporting_relationships')->whereIn('department_id', $departments)->get();
            $result = [];
            foreach ($departments as $department) {
                $reachable = [$owner];
                do {
                    $before = count($reachable);
                    foreach ($edges->where('department_id', $department) as $edge) {
                        if (in_array((int) $edge->manager_id, $reachable, true) && $members->contains(fn ($member) => (int) $member->id === (int) $edge->user_id && (int) $member->department_id === $department)) {
                            $reachable[] = (int) $edge->user_id;
                        }
                    }
                    $reachable = array_values(array_unique($reachable));
                } while (count($reachable) > $before);
                foreach ($members->where('department_id', $department)->where('responsibility', 'employee') as $member) {
                    if ((int) $member->id !== $owner && in_array((int) $member->id, $reachable, true)) {
                        $result[] = $member;
                    }
                }
            }

            return $result;
        });
    }

    public function activities(object $plan): array
    {
        return WorkReadCache::remember('activities:'.$plan->id.':'.$plan->published_revision, fn () => $this->activityRows($plan));
    }

    private function activityRows(object $plan): array
    {
        if ($plan->published_revision === null) {
            return [];
        }
        $snapshot = DB::table('performance_plan_versions')->where('plan_id', $plan->id)
            ->where('version', $plan->published_revision)->value('snapshot');
        $document = json_decode($snapshot ?? '{}', true);
        $executionDepartments = $document['execution_department_ids'] ?? null;
        $rows = [];
        foreach ($document['kpas'] ?? [] as $kpa) {
            if ($executionDepartments !== null && ! in_array($kpa['department_id'], $executionDepartments, true)) {
                continue;
            }
            foreach ($kpa['kpis'] as $kpi) {
                foreach ($kpi['activities'] as $activity) {
                    $source = [
                        'activity' => $activity['title'], 'notes' => $activity['notes'], 'due_date' => $activity['due_date'],
                        'department_id' => $kpa['department_id'], 'kpa_code' => $kpa['code'], 'kpi_code' => $kpi['code'],
                        'kpa_title' => $kpa['title'], 'kpi_title' => $kpi['title'],
                        'kpa_weight' => $kpa['weight'], 'kpi_weight' => $kpi['weight'], 'activity_weight' => $activity['weight'],
                        'target_value' => $kpi['target_value'], 'target_unit' => $kpi['target_unit'],
                        'frequency' => $kpi['frequency'], 'direction' => $kpi['direction'],
                    ];
                    $rows[] = [
                        'plan_id' => (int) $plan->id, 'plan_code' => $plan->code, 'year' => (int) $plan->year,
                        'source_revision' => (int) $plan->published_revision, 'activity_code' => $activity['code'],
                        ...$source, 'kpa_category' => $kpa['category'] ?? null,
                        'source_document' => $kpi['source_document'] ?? null,
                        'execution_mode' => $activity['execution_mode'] ?? 'delivery',
                        'sla_hours' => isset($activity['sla_hours']) && $activity['sla_hours'] !== null ? (int) $activity['sla_hours'] : null,
                        'personal_weight' => round($kpa['weight'] * $kpi['weight'] * $activity['weight'], 8),
                        'source_signature' => hash('sha256', json_encode($source, JSON_PRESERVE_ZERO_FRACTION)),
                    ];
                }
            }
        }

        return $rows;
    }

    public function workspace(Request $request): JsonResponse
    {
        $departments = $this->departments($request);
        $owner = $request->user()->id;
        $managers = $this->managers($owner, $departments);
        $allAssignments = WorkReadCache::remember('alloc:work-assignments-by-id', fn () => DB::table('work_assignments')->get()->keyBy('id'));
        $assignments = $allAssignments->filter(fn ($a) => (int) $a->owner_id === $owner)->values();
        $allDelegations = WorkReadCache::remember('kpi-delegations:all', fn () => DB::table('kpi_delegations')->get());
        $delegations = $allDelegations->filter(fn ($d) => (int) $d->owner_id === $owner)->values();
        $asgnCoOwners = WorkReadCache::remember('shared:assignment-co-owners:scope-assignment', fn () => WorkReadCache::assignmentCoOwners()
            ->where('scope', 'assignment')
            ->groupBy('work_assignment_id'));
        $asgnRootTasks = WorkReadCache::activeTasksByAssignment()
            ->map(fn ($group) => $group->whereNull('parent_task_id')->sortBy('id')->values());
        $kpiCoOwners = $delegations->isEmpty() ? collect() : WorkReadCache::remember('kpi-del-co-owners:all', fn () => DB::table('kpi_delegation_co_owners')
            ->orderBy('id')
            ->get()
            ->groupBy('kpi_delegation_id'));
        foreach ($delegations as $del) {
            $ids = ($kpiCoOwners->get($del->id) ?? collect())->pluck('user_id')->map(fn ($id) => (int) $id)->all();
            $del->co_owner_ids = array_values(array_unique([(int) $del->assignee_id, ...$ids]));
        }
        $rows = [];
        $seen = [];
        foreach (DB::table('performance_plans')->where('owner_id', $owner)->whereNotNull('published_revision')->orderByDesc('year')->get() as $plan) {
            foreach ($this->activities($plan) as $activity) {
                if (! in_array($activity['department_id'], $departments, true)) {
                    continue;
                }
                $rawAssignment = $assignments->first(fn ($row) => (int) $row->plan_id === $activity['plan_id'] && $row->activity_code === $activity['activity_code']);
                $assignment = $rawAssignment ? clone $rawAssignment : null;
                if ($assignment) {
                    $seen[] = (int) $assignment->id;
                    $assignment->reported_progress = (float) $assignment->reported_progress;
                    $assignment->confirmed_progress = (float) $assignment->confirmed_progress;
                    $assignment->due_date = $assignment->due_date ? substr((string) $assignment->due_date, 0, 10) : null;
                    $coIds = ($asgnCoOwners->get($assignment->id) ?? collect())->pluck('user_id')->map(fn ($id) => (int) $id)->all();
                    $assignment->co_owner_ids = array_values(array_unique([(int) $assignment->assignee_id, ...$coIds]));
                    $genRootTasks = ($asgnRootTasks->get($assignment->id) ?? collect())
                        ->filter(fn ($t) => (int) $t->generation === (int) $assignment->delivery_generation)
                        ->values();
                    $assignment->task_weights = $genRootTasks->mapWithKeys(fn ($t) => [(string) $t->assignee_id => (float) $t->weight])->all();
                    $assignment->own_review_configured = (int) $assignment->owner_id === (int) $assignment->assignee_id && $genRootTasks->isNotEmpty();
                    if (! app(DeliveryController::class)->context($assignment)['valid']) {
                        $assignment->confirmed_progress = 0;
                    }
                }
                $eligible = ! $assignment || $this->recipientRole($owner, (int) $assignment->assignee_id, $activity['department_id']) === $assignment->recipient_role;
                $delegation = $delegations->first(fn ($row) => (int) $row->plan_id === $activity['plan_id'] && $row->kpi_code === $activity['kpi_code']);
                $rows[] = [...$activity, 'timeliness' => $assignment && app(DeliveryController::class)->context($assignment)['valid'] ? app(TimelinessController::class)->forAssignment($assignment)['summary'] : null, 'assignment' => $assignment,
                    'source_changed' => $assignment && $assignment->source_signature !== $activity['source_signature'],
                    'assignee_eligible' => $eligible,
                    'delegation' => $delegation,
                ];
                if ($assignment && ($assignment->source_signature !== $activity['source_signature'] || ! $eligible)) {
                    $assignment->confirmed_progress = 0;
                }
            }
        }

        $members = DB::table('department_memberships as m')->join('users as u', 'u.id', '=', 'm.user_id')
            ->whereIn('m.department_id', $departments)->where('u.is_active', true)->orderBy('u.name')
            ->get(['u.id', 'u.name', 'u.designation', 'u.employee_number', 'u.system_role', 'u.avatar_path', 'm.department_id', 'm.responsibility'])
            ->map(function ($row) {
                $row->avatar_url = ProfilePhotoController::url((int) $row->id, $row->avatar_path);
                unset($row->avatar_path);

                return $row;
            });
        $relationships = DB::table('reporting_relationships')->whereIn('department_id', $departments)->get();
        $team = [];
        foreach ($departments as $department) {
            $reachable = [$owner];
            do {
                $before = count($reachable);
                foreach ($relationships->where('department_id', $department) as $relationship) {
                    if (in_array((int) $relationship->manager_id, $reachable, true) && $members->contains(fn ($member) => (int) $member->id === (int) $relationship->user_id && (int) $member->department_id === $department)) {
                        $reachable[] = (int) $relationship->user_id;
                    }
                }
                $reachable = array_values(array_unique($reachable));
            } while (count($reachable) > $before);
            foreach ($members->where('department_id', $department) as $member) {
                if ((int) $member->id !== $owner && in_array((int) $member->id, $reachable, true)) {
                    $team[] = $member;
                }
            }
        }
        $departmentMembers = $members
            ->filter(fn ($member) => (int) $member->id !== $owner && $member->system_role === 'member' && in_array($member->responsibility, ['hof', 'manager', 'employee'], true))
            ->values();
        $departmentOverview = $this->departmentStaffOverview($departments, $departmentMembers, $allAssignments);

        return response()->json([
            'activities' => $rows, 'managers' => $managers, 'team' => $team,
            'department_members' => $departmentMembers,
            'department_overview' => $departmentOverview,
            'employees' => $this->employees($owner, $departments),
            'kpis' => app(KpiAssignmentController::class)->summaries($rows, $delegations),
            'departments' => DB::table('departments')->whereIn('id', $departments)->orderBy('name')->get(['id', 'name', 'code']),
            'retired_assignments' => $assignments->reject(fn ($row) => in_array((int) $row->id, $seen, true))
                ->map(fn ($row) => ['id' => $row->id, 'plan_id' => $row->plan_id, 'activity_code' => $row->activity_code])->values(),
        ]);
    }

    private function departmentStaffOverview(array $departments, $departmentMembers, $allAssignments): array
    {
        if ($departmentMembers->isEmpty()) {
            return [];
        }
        $memberByKey = [];
        $memberIds = [];
        foreach ($departmentMembers as $m) {
            $uid = (int) $m->id;
            $did = (int) $m->department_id;
            $memberIds[$uid] = true;
            $memberByKey[$uid.':'.$did] = $m;
        }
        $deptSet = array_flip($departments);
        $tasksByAsgn = WorkReadCache::activeTasksByAssignment();
        $delivery = app(DeliveryController::class);
        $alloc = app(PersonalAllocationController::class);

        $buckets = [];
        foreach ($allAssignments as $assignment) {
            $deptId = (int) $assignment->department_id;
            if (! isset($deptSet[$deptId])) {
                continue;
            }
            $allTasks = ($tasksByAsgn->get($assignment->id) ?? collect())
                ->filter(fn ($t) => (int) $t->generation === (int) $assignment->delivery_generation)
                ->values();
            if ($allTasks->isEmpty()) {
                continue;
            }
            $parentIds = $allTasks->pluck('parent_task_id')->filter()->map(fn ($id) => (int) $id)->flip();
            $leafTasks = $allTasks->filter(fn ($t) => ! $parentIds->has((int) $t->id) && isset($memberIds[(int) $t->assignee_id]))->values();
            if ($leafTasks->isEmpty()) {
                continue;
            }
            $context = $delivery->context($assignment);
            if (! $context['valid']) {
                continue;
            }
            $activity = $context['activity'];
            $year = (int) ($activity['year'] ?? now()->year);
            $isOp = ($activity['execution_mode'] ?? 'delivery') === 'operational';

            foreach ($leafTasks as $task) {
                $uid = (int) $task->assignee_id;
                $m = $memberByKey[$uid.':'.$deptId] ?? null;
                if (! $m) {
                    continue;
                }
                $key = $year.':'.$deptId.':'.$uid;
                if (! isset($buckets[$key])) {
                    $buckets[$key] = [
                        'user_id' => $uid,
                        'name' => $m->name,
                        'employee_number' => $m->employee_number,
                        'designation' => $m->designation,
                        'avatar_url' => $m->avatar_url ?? null,
                        'department_id' => $deptId,
                        'responsibility' => $m->responsibility,
                        'year' => $year,
                        'total_tasks' => 0,
                        'completed_tasks' => 0,
                        'pending_reviews' => 0,
                        'operational_tasks' => 0,
                        'delivery_tasks' => 0,
                        'reported_sum' => 0.0,
                    ];
                }
                $buckets[$key]['total_tasks']++;
                if ($isOp) {
                    $buckets[$key]['operational_tasks']++;
                } else {
                    $buckets[$key]['delivery_tasks']++;
                }
                if ((float) $task->confirmed_progress >= 100.0) {
                    $buckets[$key]['completed_tasks']++;
                }
                if ($task->status === 'submitted') {
                    $buckets[$key]['pending_reviews']++;
                }
                $buckets[$key]['reported_sum'] += (float) $task->reported_progress;
            }
        }

        $result = [];
        foreach ($buckets as $row) {
            $live = $alloc->liveScore($row['user_id'], $row['year']);
            $liveScore = $live['current'] ? round((float) $live['confirmed_completion'], 2) : 0.0;
            $avgReported = $row['total_tasks'] > 0 ? round($row['reported_sum'] / $row['total_tasks'], 2) : 0.0;
            unset($row['reported_sum']);
            $row['live_score'] = $liveScore;
            $row['avg_reported'] = $avgReported;
            $result[] = $row;
        }

        usort($result, fn (array $a, array $b): int => [$b['live_score'], $a['name']] <=> [$a['live_score'], $b['name']]);

        return $result;
    }

    public function assign(Request $request): JsonResponse
    {
        $editing = RequirePlanningAccess::canEdit($request->user()) && $request->is('api/planning/work/*');
        $departments = $editing ? RequirePlanningAccess::departmentIds($request->user())->all() : $this->departments($request);
        $data = $request->validate([
            'plan_id' => ['required', 'integer'], 'activity_code' => ['required', 'string', 'max:64'],
            'source_revision' => ['required', 'integer', 'min:1'], 'version' => ['required', 'integer', 'min:0'],
            'assignee_id' => ['required_without:assignee_ids', 'nullable', 'integer'],
            'assignee_ids' => ['sometimes', 'array', 'min:1', 'max:10'],
            'assignee_ids.*' => ['integer'],
            'weights' => ['sometimes', 'nullable', 'array'],
            'weights.*' => ['numeric', 'between:0.0001,1'],
            'due_date' => ['nullable', 'date_format:Y-m-d'],
            'instructions' => ['nullable', 'string', 'max:1000'],
            'use_kpi_owner' => ['sometimes', 'boolean'],
            'proposed_personal_weight' => ['nullable', 'numeric', 'between:0,1'],
        ]);
        DB::transaction(function () use ($request, $departments, $data, $editing): void {
            $plan = DB::table('performance_plans')->where('id', $data['plan_id'])->lockForUpdate()->first();
            abort_unless($plan && ((int) $plan->owner_id === $request->user()->id || $editing && RequirePlanningAccess::canManagePlan($request->user(), (int) $plan->id)), 403, 'You can assign only your own published plan activities.');
            abort_unless((int) $plan->published_revision === (int) $data['source_revision'], 409, 'The published plan changed. Refresh the work dashboard.');
            $activity = collect($this->activities($plan))->firstWhere('activity_code', $data['activity_code']);
            abort_unless($activity && in_array($activity['department_id'], $departments, true), 422, 'Choose a current published activity in your department.');
            if ($editing) {
                abort_unless(DB::table('department_memberships as m')->join('users as u', 'u.id', '=', 'm.user_id')
                    ->where('m.user_id', $plan->owner_id)->where('m.department_id', $activity['department_id'])
                    ->where('m.responsibility', 'hof')->where('u.is_active', true)->where('u.system_role', 'member')->exists(), 422, 'The plan owner must be an active HOF in this department.');
            }
            $existing = DB::table('work_assignments')->where('plan_id', $plan->id)->where('activity_code', $data['activity_code'])->lockForUpdate()->first();
            abort_unless((int) ($existing->version ?? 0) === (int) $data['version'], 409, 'This assignment changed. Refresh before saving.');
            $delegation = DB::table('kpi_delegations')->where('plan_id', $plan->id)->where('kpi_code', $activity['kpi_code'])->first();
            $inherit = (bool) ($data['use_kpi_owner'] ?? false);
            abort_if($inherit && ! $delegation, 422, 'This KPI has no delegated owner.');
            if ($inherit) {
                $summary = collect(app(KpiAssignmentController::class)->summaries($this->activities($plan), collect([$delegation])))->firstWhere('kpi_code', $activity['kpi_code']);
                abort_unless($summary && $summary['valid'], 409, 'Review the changed KPI delegation before restoring inherited ownership.');
            }
            if ($inherit) {
                $delCoIds = DB::table('kpi_delegation_co_owners')->where('kpi_delegation_id', $delegation->id)->orderBy('id')->pluck('user_id')->map(fn ($id) => (int) $id)->all();
                $assignees = array_values(array_unique([(int) $delegation->assignee_id, ...$delCoIds]));
            } else {
                $rawIds = ! empty($data['assignee_ids']) ? $data['assignee_ids'] : [$data['assignee_id']];
                $assignees = array_values(array_unique(array_map('intval', $rawIds)));
            }
            $assignee = $assignees[0];
            $record = $this->writeAssignment($request, $plan, $activity, $assignee, $data, $delegation, $inherit, $assignees);
            if (isset($data['proposed_personal_weight'])) {
                $key = 'assignment:'.$record->id.':'.$record->delivery_generation;
                if ($this->recipientRole((int) $plan->owner_id, $assignee, $activity['department_id']) === 'employee') {
                    $task = DB::table('delivery_tasks')->where('assignment_id', $record->id)->where('generation', $record->delivery_generation)->where('is_active', true)->first();
                    $key = 'task:'.$task->id.':'.$record->delivery_generation;
                }
                app(PersonalAllocationController::class)->proposeWeight($request->user()->id, $assignee, $key, (float) $data['proposed_personal_weight']);
            }
        });

        return response()->json(['message' => 'Assignment saved.']);
    }

    public function writeAssignment(Request $request, object $plan, array $activity, int $assignee, array $data, ?object $delegation = null, bool $inherit = false, array $coOwners = []): object
    {
        $coOwners = array_values(array_unique(array_map('intval', $coOwners !== [] ? [$assignee, ...$coOwners] : [$assignee])));
        $rolesByUser = [];
        foreach ($coOwners as $uid) {
            $memberRole = $this->recipientRole((int) $plan->owner_id, $uid, (int) $activity['department_id']);
            if ($memberRole === null) {
                throw ValidationException::withMessages(['assignee_id' => 'Choose yourself, a reporting manager or an employee under your HOF scope in this department.']);
            }
            $rolesByUser[$uid] = $memberRole;
        }
        $role = $rolesByUser[$assignee];
        $existing = DB::table('work_assignments')->where('plan_id', $plan->id)->where('activity_code', $activity['activity_code'])->lockForUpdate()->first();
        $reset = ! $existing || (int) $existing->assignee_id !== $assignee || $existing->source_signature !== $activity['source_signature']
            || $existing->recipient_role !== $role || ! app(DeliveryController::class)->context($existing)['valid'];
        $attributes = [
            'owner_id' => $plan->owner_id, 'assignee_id' => $assignee, 'department_id' => $activity['department_id'],
            'source_revision' => $plan->published_revision, 'source_signature' => $activity['source_signature'],
            'delegation_id' => $delegation?->id, 'ownership_mode' => $inherit ? 'kpi' : 'activity',
            'recipient_role' => $role,
            'due_date' => $data['due_date'] ?? null, 'instructions' => $data['instructions'] ?? null,
            'version' => ($existing->version ?? 0) + 1, 'updated_at' => now(),
        ];
        $isOperational = ($activity['execution_mode'] ?? 'delivery') === 'operational';
        if ($reset) {
            $baseline = $isOperational ? 100 : 0;
            $attributes = [...$attributes, 'reported_progress' => $baseline, 'progress_note' => null, 'confirmed_progress' => $baseline, 'delivery_generation' => $existing ? $existing->delivery_generation + 1 : 1];
        }
        if ($existing) {
            DB::table('work_assignments')->where('id', $existing->id)->update($attributes);
            $id = $existing->id;
        } else {
            $id = DB::table('work_assignments')->insertGetId([...$attributes, 'plan_id' => $plan->id, 'activity_code' => $activity['activity_code'], 'created_at' => now()]);
        }
        $record = DB::table('work_assignments')->find($id);
        $directExecutors = array_values(array_filter($coOwners, fn ($uid) => in_array($rolesByUser[$uid], ['employee', 'own'], true)));
        $allocChanged = false;
        if ($directExecutors !== []) {
            $executorWeights = DeliveryController::resolveSplitWeights($directExecutors, $data['weights'] ?? null, 'weights');
            $existingTasks = DB::table('delivery_tasks')
                ->where('assignment_id', $id)
                ->where('generation', $record->delivery_generation)
                ->where('is_active', true)
                ->whereNull('parent_task_id')
                ->orderBy('id')
                ->get();
            $existingIds = $existingTasks->pluck('id')->all();
            $existingByAssignee = $existingTasks->keyBy('assignee_id');
            $allocChanged = $existingTasks->count() !== count($directExecutors)
                || collect($directExecutors)->contains(fn ($uid) => ! $existingByAssignee->has($uid) || abs((float) $existingByAssignee[$uid]->weight - $executorWeights[$uid]) > 0.00005);
            if (! $reset && $existingIds !== [] && $allocChanged) {
                abort_if(DB::table('delivery_tasks')->whereIn('parent_task_id', $existingIds)->where('is_active', true)->exists(), 409, 'A team member has already divided this work.');
                abort_if((! $isOperational && $existingTasks->contains(fn ($t) => (float) $t->reported_progress > 0)) || DB::table('task_submissions')->whereIn('task_id', $existingIds)->exists(), 409, 'Activity owners and % shares are locked after work starts or is submitted.');
            }
            $keptIds = [];
            $title = mb_substr($activity['activity'], 0, 500);
            foreach ($directExecutors as $uid) {
                $weight = $executorWeights[$uid];
                $workKind = count($directExecutors) === 1 ? 'activity' : 'task';
                $existingTask = $existingByAssignee->get($uid);
                if ($existingTask && ! $reset) {
                    $taskId = (int) $existingTask->id;
                    DB::table('delivery_tasks')->where('id', $taskId)->update([
                        'work_kind' => $workKind,
                        'title' => $title,
                        'weight' => $weight,
                        'due_date' => $attributes['due_date'],
                        'instructions' => $attributes['instructions'],
                        'version' => $existingTask->version + 1,
                        'updated_at' => now(),
                    ]);
                    $keptIds[] = $taskId;
                } else {
                    $keptIds[] = DB::table('delivery_tasks')->insertGetId([
                        'assignment_id' => $id,
                        'generation' => $record->delivery_generation,
                        'manager_id' => $plan->owner_id,
                        'work_kind' => $workKind,
                        'assignee_id' => $uid,
                        'reviewer_id' => $plan->owner_id,
                        'title' => $title,
                        'weight' => $weight,
                        'status' => $isOperational ? 'approved' : 'not_started',
                        'reported_progress' => $isOperational ? 100 : 0,
                        'confirmed_progress' => $isOperational ? 100 : 0,
                        'due_date' => $attributes['due_date'],
                        'instructions' => $attributes['instructions'],
                        'created_at' => now(),
                        'updated_at' => now(),
                    ]);
                }
            }
            $removedIds = array_values(array_diff($existingIds, $keptIds));
            if ($removedIds !== []) {
                abort_if(
                    DB::table('service_incidents')->whereIn('target_task_id', $removedIds)->where('status', 'closed')->where('deduction_pct', '>', 0)->exists(),
                    409,
                    'Cannot remove an assignee who already has a recorded performance deduction on this activity.'
                );
                DB::table('delivery_tasks')->whereIn('id', $removedIds)->update(['is_active' => false, 'updated_at' => now()]);
            }
        }
        $previousCoOwners = DB::table('assignment_co_owners')->where('work_assignment_id', $id)->where('scope', 'assignment')->pluck('user_id')->map(fn ($uid) => (int) $uid)->all();
        DB::table('assignment_co_owners')->where('work_assignment_id', $id)->where('scope', 'assignment')->delete();
        foreach ($coOwners as $uid) {
            $memberRole = $rolesByUser[$uid];
            DB::table('assignment_co_owners')->insert([
                'work_assignment_id' => $id,
                'task_id' => null,
                'scope' => 'assignment',
                'user_id' => $uid,
                'recipient_role' => $memberRole,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            if (! $inherit && $uid !== (int) $request->user()->id && ($reset || ! in_array($uid, $previousCoOwners, true) || $existing?->due_date != $attributes['due_date'] || $existing?->instructions !== $attributes['instructions'])) {
                $sharedLabel = count($coOwners) > 1
                    ? (in_array($memberRole, ['employee', 'own'], true) ? ' (individual % share)' : ' (shared with '.count($coOwners).' co-owners)')
                    : '';
                NotificationController::send($uid, 'assignment:'.$id.':'.$record->version.':'.$uid, 'assignment', 'Activity assigned or updated'.$sharedLabel.': '.$activity['activity'], ['workspace' => 'delivery', 'page' => $memberRole === 'employee' ? 'tasks' : 'activities', 'search' => $activity['activity']]);
            }
        }
        if ($directExecutors !== [] && ((! $reset && $allocChanged) || ($isOperational && DB::table('service_incidents')->where('work_assignment_id', $id)->where('status', 'closed')->exists()))) {
            if ($isOperational) {
                app(ServiceIncidentController::class)->syncOperationalAssignment((int) $id);
            } else {
                app(DeliveryController::class)->rollup($record);
            }
            DB::table('work_assignments')->where('id', $id)->update(['version' => $attributes['version']]);
            $record = DB::table('work_assignments')->find($id);
        }
        $this->audit($request, 'work.assigned', $activity['activity_code'], $existing ? (array) $existing : null, [...$attributes, 'co_owner_ids' => $coOwners]);

        return $record;
    }

    public function progress(Request $request, int $assignment): JsonResponse
    {
        $departments = $this->departments($request);
        $data = $request->validate([
            'version' => ['required', 'integer', 'min:1'], 'reported_progress' => ['required', 'numeric', 'between:0,100'],
            'progress_note' => ['required', 'string', 'max:1000'],
        ]);
        DB::transaction(function () use ($request, $departments, $data, $assignment): void {
            $reference = DB::table('work_assignments')->find($assignment);
            abort_unless($reference && (int) $reference->owner_id === $request->user()->id && (int) $reference->assignee_id === $request->user()->id, 403, 'Only your own work can be updated here.');
            $plan = DB::table('performance_plans')->where('id', $reference->plan_id)->lockForUpdate()->first();
            $record = DB::table('work_assignments')->where('id', $assignment)->lockForUpdate()->first();
            abort_unless((int) $record->assignee_id === $request->user()->id && (int) $record->version === (int) $data['version'], 409, 'This assignment changed. Refresh before saving.');
            $activity = collect($this->activities($plan))->firstWhere('activity_code', $record->activity_code);
            $tasks = DB::table('delivery_tasks')->where('assignment_id', $assignment)->where('generation', $record->delivery_generation)->where('is_active', true)->get();
            abort_if(DB::table('work_replacements')->whereIn('task_id', $tasks->pluck('id'))->exists(), 409, 'Open the individual task to report progress on its remaining original portion.');
            abort_if($tasks->count() > 1 || ($tasks->isNotEmpty() && ((int) $tasks->first()->assignee_id !== $request->user()->id || in_array($tasks->first()->status, ['submitted', 'approved'], true))), 409, 'Open the work breakdown to update its individual tasks.');
            abort_unless($activity && in_array($activity['department_id'], $departments, true) && $record->source_signature === $activity['source_signature'], 409, 'The published activity changed. Review its assignment before updating progress.');
            $attributes = ['reported_progress' => round((float) $data['reported_progress'], 2), 'progress_note' => $data['progress_note'], 'version' => $record->version + 1, 'updated_at' => now()];
            if ($tasks->isNotEmpty()) {
                DB::table('delivery_tasks')->where('id', $tasks->first()->id)->update([
                    'reported_progress' => $attributes['reported_progress'], 'progress_note' => $data['progress_note'],
                    'status' => 'in_progress', 'version' => $tasks->first()->version + 1, 'updated_at' => now(),
                ]);
            }
            DB::table('work_assignments')->where('id', $assignment)->update($attributes);
            $this->audit($request, 'work.progress_updated', $record->activity_code, (array) $record, $attributes);
        });

        return response()->json(['message' => 'Reported progress saved. This is not approved completion.']);
    }

    private function audit(Request $request, string $action, string $subject, ?array $before, array $after): void
    {
        DB::table('admin_activity')->insert([
            'actor_id' => $request->user()->id, 'action' => $action, 'subject' => $subject,
            'before_data' => $before ? json_encode($before) : null, 'after_data' => json_encode($after), 'created_at' => now(),
        ]);
    }
}
