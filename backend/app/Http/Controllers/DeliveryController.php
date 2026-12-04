<?php

namespace App\Http\Controllers;

use App\Http\Middleware\RequireDeliveryAccess;
use App\Http\Middleware\RequirePlanningAccess;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class DeliveryController extends Controller
{
    private function isIncomingActivity(object $task, object $assignment): bool
    {
        if ((int) $task->manager_id === (int) $task->assignee_id || ! $this->membership((int) $task->assignee_id, (int) $assignment->department_id, 'manager')) {
            return false;
        }

        return ($task->work_kind ?? 'task') === 'activity';
    }

    private function requirePersonalTask(object $task, object $assignment): void
    {
        if ((int) $task->manager_id === (int) $task->assignee_id || ! $this->membership((int) $task->assignee_id, (int) $assignment->department_id, 'manager')) {
            return;
        }
        if ((float) $task->reported_progress > 0 || DB::table('task_submissions')->where('task_id', $task->id)->exists()) {
            return;
        }
        abort_if(DB::table('kpi_handoff_activities')->where('task_id', $task->id)->exists()
            || $this->isIncomingActivity($task, $assignment), 409,
            'Open Assigned activities and choose Keep with me or allocate the activity before updating or submitting work.');
    }

    public function canDivide(int $user, int $department): bool
    {
        return $this->membership($user, $department, 'manager') || $this->membership($user, $department, 'hof');
    }

    private function membership(int $user, int $department, string $role): bool
    {
        return WorkReadCache::hasActiveRole($user, $department, $role);
    }

    private function reports(int $user, int $manager, int $department): bool
    {
        return WorkReadCache::reports($user, $manager, $department);
    }

    public function employeeEligible(int $user, object $assignment, ?int $taskManagerId = null): bool
    {
        if ($user === (int) $assignment->assignee_id) {
            return true;
        }
        $dept = (int) $assignment->department_id;
        if ($this->activeMember($user, $dept) && $this->reports($user, (int) $assignment->assignee_id, $dept)) {
            return true;
        }
        $coOwnersByAsgn = WorkReadCache::remember('shared:assignment-co-owners:scope-assignment', fn () => WorkReadCache::assignmentCoOwners()
            ->where('scope', 'assignment')
            ->groupBy('work_assignment_id'));
        $coOwners = $coOwnersByAsgn->get($assignment->id) ?? collect();
        if (in_array($assignment->recipient_role, ['employee', 'own'], true)
            && $coOwners->contains(fn ($row) => (int) $row->user_id === $user)) {
            return app(HofWorkController::class)->recipientRole((int) $assignment->owner_id, $user, $dept) !== null;
        }
        if ($taskManagerId !== null
            && $coOwners->contains(fn ($row) => (int) $row->user_id === $taskManagerId && $row->recipient_role === 'manager')
            && app(HofWorkController::class)->recipientRole((int) $assignment->owner_id, $taskManagerId, $dept) === 'manager') {
            return $user === $taskManagerId || ($this->activeMember($user, $dept) && $this->reports($user, $taskManagerId, $dept));
        }

        return false;
    }

    private function activeMember(int $user, int $department): bool
    {
        return WorkReadCache::isActiveMember($user, $department);
    }

    public function taskEligible(object $task, object $assignment): bool
    {
        return WorkReadCache::remember('eligible:'.$task->id.':'.$task->assignee_id.':'.$task->version.':'.$assignment->delivery_generation, fn () => $this->eligibleResult($task, $assignment));
    }

    private function eligibleResult(object $task, object $assignment): bool
    {
        if (! $task->is_active || (int) $task->assignment_id !== (int) $assignment->id || (int) $task->generation !== (int) $assignment->delivery_generation) {
            return false;
        }
        if ($task->parent_task_id === null) {
            if ((int) $assignment->owner_id === (int) $assignment->assignee_id && (int) $task->assignee_id === (int) $assignment->owner_id && ! $this->membership((int) $assignment->owner_id, (int) $assignment->department_id, 'hof')) {
                if (! $this->activeMember((int) $task->reviewer_id, (int) $assignment->department_id) || ! $this->reports((int) $assignment->owner_id, (int) $task->reviewer_id, (int) $assignment->department_id)) {
                    return false;
                }
            }

            return $this->employeeEligible((int) $task->assignee_id, $assignment, (int) $task->manager_id);
        }
        $allActive = WorkReadCache::activeTasksById();
        $parent = $allActive->get($task->parent_task_id) ?? DB::table('delivery_tasks')->find($task->parent_task_id);

        return $parent && (int) $parent->id < (int) $task->id
            && (int) $parent->assignment_id === (int) $task->assignment_id
            && (int) $task->manager_id === (int) $parent->assignee_id
            && $this->taskEligible($parent, $assignment)
            && ((int) $task->assignee_id === (int) $parent->assignee_id
                || ($this->activeMember((int) $task->assignee_id, (int) $assignment->department_id)
                    && $this->reports((int) $task->assignee_id, (int) $parent->assignee_id, (int) $assignment->department_id)));
    }

    public function selfConfirmable(object $task, object $assignment): bool
    {
        return (int) $task->assignee_id === (int) $assignment->owner_id
            && $this->membership((int) $task->assignee_id, (int) $assignment->department_id, 'hof');
    }

    public function context(object $assignment, ?object $plan = null): array
    {
        $plan ??= WorkReadCache::remember('plan:'.$assignment->plan_id, fn () => DB::table('performance_plans')->find($assignment->plan_id));

        return WorkReadCache::remember('context:'.$assignment->id.':'.$assignment->version.':'.($plan->published_revision ?? 'none'), fn () => $this->contextResult($assignment, $plan));
    }

    private function contextResult(object $assignment, ?object $plan = null): array
    {
        $plan ??= WorkReadCache::remember('plan:'.$assignment->plan_id, fn () => DB::table('performance_plans')->find($assignment->plan_id));
        $activity = null;
        if ($plan) {
            $byCode = WorkReadCache::remember('activities-by-code:'.$plan->id.':'.$plan->published_revision, fn () => collect(app(HofWorkController::class)->activities($plan))->keyBy('activity_code'));
            $activity = $byCode->get($assignment->activity_code);
        }
        $valid = $activity && (int) $plan->owner_id === (int) $assignment->owner_id
            && ($this->membership((int) $assignment->owner_id, (int) $assignment->department_id, 'hof') || ((int) $assignment->owner_id === (int) $assignment->assignee_id && $this->activeMember((int) $assignment->owner_id, (int) $assignment->department_id)))
            && app(HofWorkController::class)->recipientRole((int) $assignment->owner_id, (int) $assignment->assignee_id, (int) $assignment->department_id) === $assignment->recipient_role
            && $assignment->source_signature === $activity['source_signature'];
        $activeTasks = collect();
        if ($valid) {
            $activeTasks = (WorkReadCache::activeTasksByAssignment()->get($assignment->id) ?? collect())
                ->filter(fn ($t) => (int) $t->generation === (int) $assignment->delivery_generation);
            $valid = ! $activeTasks->contains(fn ($task) => ! $this->taskEligible($task, $assignment));
            $valid = $valid && app(KpiHandoffController::class)->activityEligible($assignment);
        }
        if ($valid && $activeTasks->isNotEmpty()) {
            $replacementsByTask = WorkReadCache::remember('work-replacements:by-task', fn () => DB::table('work_replacements as r')
                ->join('extra_work_assignments as e', 'e.id', '=', 'r.extra_assignment_id')
                ->get(['r.*', 'e.title as extra_title', 'e.confirmed_progress as extra_confirmed_progress', 'e.reported_progress as extra_reported_progress'])
                ->keyBy('task_id'));
            $valid = ! $activeTasks->contains(function ($task) use ($replacementsByTask): bool {
                $replacement = $replacementsByTask->get($task->id);
                if (! $replacement) {
                    return false;
                }
                $extra = DB::table('extra_work_assignments')->find($replacement->extra_assignment_id);

                return ! $extra || (int) $extra->assignee_id !== (int) $task->assignee_id || ! app(ExtraWorkController::class)->assignmentValid($extra);
            });
        }

        return ['activity' => $activity, 'valid' => (bool) $valid];
    }

    private function currentTasks(object $assignment): Collection
    {
        return DB::table('delivery_tasks')->where('assignment_id', $assignment->id)->where('generation', $assignment->delivery_generation)->where('is_active', true)->whereNull('parent_task_id')->orderBy('id')->get();
    }

    private function allocationReady(object $assignment): bool
    {
        $tasks = $this->currentTasks($assignment);

        return $tasks->isNotEmpty() && abs($tasks->sum('weight') - 1) < 0.00005;
    }

    public function lockAssignment(int $id): array
    {
        $reference = DB::table('work_assignments')->find($id);
        abort_unless($reference, 404);
        $plan = DB::table('performance_plans')->where('id', $reference->plan_id)->lockForUpdate()->first();
        $assignment = DB::table('work_assignments')->where('id', $id)->lockForUpdate()->first();
        abort_unless($this->context($assignment, $plan)['valid'], 409, 'The activity or reporting relationship changed. The HOF must review its assignment.');

        return [$assignment, $plan];
    }

    public function workspace(Request $request): JsonResponse
    {
        $user = $request->user()->id;
        $managed = [];
        $own = [];
        $reviews = [];
        $supervisedTasks = [];
        $taskIds = [];
        $delegatedKpis = app(KpiAssignmentController::class)->forRecipient($user);
        $handoffTasks = collect($delegatedKpis)->filter(fn ($kpi) => $kpi['handoff_kind'] === 'handoff')
            ->flatMap(fn ($kpi) => array_map(fn ($row) => ['task_id' => $row['handoff_task_id'], 'link_key' => $kpi['link_key'], 'valid' => $kpi['valid']], $kpi['activities']))->keyBy('task_id');
        $allCoOwners = WorkReadCache::assignmentCoOwners();
        $coAssignmentIds = $allCoOwners->where('user_id', $user)->pluck('work_assignment_id')->map(fn ($id) => (int) $id)->unique()->all();
        $subordinateDeptMap = $this->supervisedSubordinateDeptMap($user);
        $subordinateIds = array_keys($subordinateDeptMap);
        $subordinateSet = array_flip($subordinateIds);
        $allTasksByAsgn = WorkReadCache::activeTasksByAssignment();
        $candidateIds = $allTasksByAsgn->flatten(1)
            ->filter(fn ($t) => (int) $t->assignee_id === $user || (int) $t->reviewer_id === $user || isset($subordinateSet[(int) $t->assignee_id]))
            ->pluck('assignment_id')
            ->map(fn ($id) => (int) $id)
            ->unique()
            ->all();
        $allAssignments = WorkReadCache::remember('alloc:work-assignments-by-id', fn () => DB::table('work_assignments')->get()->keyBy('id'));
        $assignments = $allAssignments->filter(fn ($a) => (int) $a->assignee_id === $user
            || in_array((int) $a->id, $candidateIds, true)
            || in_array((int) $a->id, $coAssignmentIds, true))->values();
        $allCoOwnersByAsgn = $allCoOwners->groupBy('work_assignment_id');
        $preloadedTasksByAsgn = $allTasksByAsgn->map(fn ($group) => $group->sortBy('id')->values());
        $preloadedTaskIds = $assignments->flatMap(fn ($a) => ($preloadedTasksByAsgn->get($a->id) ?? collect())->pluck('id'))->all();
        $preloadedSubsByTask = WorkReadCache::submissionsByTask();
        $preloadedHandoffTaskIds = $preloadedTaskIds === [] ? collect() : WorkReadCache::remember('delivery:handoff-task-ids', fn () => DB::table('kpi_handoff_activities')
            ->pluck('task_id')->map(fn ($id) => (int) $id)->flip());
        $hasReportsDepts = WorkReadCache::reportingEdges()->where('manager_id', $user)->pluck('department_id')->map(fn ($id) => (int) $id)->unique()->flip();
        foreach ($assignments as $assignment) {
            $context = $this->context($assignment);
            $activity = $context['activity'];
            $allTasks = ($preloadedTasksByAsgn->get($assignment->id) ?? collect())
                ->filter(fn ($t) => (int) $t->generation === (int) $assignment->delivery_generation)->values();
            $tasks = $allTasks->whereNull('parent_task_id')->values();
            $ready = $tasks->isNotEmpty() && abs($tasks->sum('weight') - 1) < 0.00005;
            $asgnSubs = $allTasks->flatMap(fn ($t) => $preloadedSubsByTask->get($t->id) ?? collect())->values();
            $timeliness = app(TimelinessController::class)->forAssignment($assignment, $allTasks, $asgnSubs);
            $asgnCoRows = $allCoOwnersByAsgn->get($assignment->id) ?? collect();
            $parentCoOwnerIds = array_values(array_unique([
                (int) $assignment->assignee_id,
                ...$asgnCoRows->where('scope', 'assignment')->pluck('user_id')->map(fn ($id) => (int) $id)->all(),
            ]));
            $parent = [
                'id' => (int) $assignment->id, 'version' => (int) $assignment->version, 'generation' => (int) $assignment->delivery_generation,
                'owner_id' => (int) $assignment->owner_id, 'manager_id' => (int) $assignment->assignee_id,
                'co_owner_ids' => $parentCoOwnerIds,
                'department_id' => (int) $assignment->department_id, 'activity' => $activity['activity'] ?? $assignment->activity_code,
                'activity_code' => $assignment->activity_code, 'kpa_title' => $activity['kpa_title'] ?? '', 'kpi_title' => $activity['kpi_title'] ?? '',
                'kpa_category' => $activity['kpa_category'] ?? null,
                'source_document' => $activity['source_document'] ?? null,
                'execution_mode' => $activity['execution_mode'] ?? 'delivery',
                'sla_hours' => $activity['sla_hours'] ?? null,
                'plan_id' => (int) $assignment->plan_id, 'kpa_code' => $activity['kpa_code'] ?? null, 'kpi_code' => $activity['kpi_code'] ?? null,
                'activity_weight' => $activity['activity_weight'] ?? 0,
                'year' => $activity['year'] ?? null, 'personal_weight' => $activity['personal_weight'] ?? 0,
                'due_date' => $assignment->due_date ? substr((string) $assignment->due_date, 0, 10) : null,
                'timeliness' => $context['valid'] ? $timeliness['summary'] : null,
                'instructions' => $assignment->instructions, 'valid' => $context['valid'], 'allocation_ready' => $ready,
                'confirmed_progress' => $context['valid'] && ($ready || ($activity['execution_mode'] ?? 'delivery') === 'operational') ? (float) $assignment->confirmed_progress : 0,
                'reported_progress' => (float) $assignment->reported_progress,
                'recipient_role' => app(HofWorkController::class)->recipientRole((int) $assignment->owner_id, (int) $assignment->assignee_id, (int) $assignment->department_id),
                'ownership_mode' => $assignment->ownership_mode,
                'delegation_id' => $assignment->delegation_id,
                'linked_kpa_key' => $assignment->ownership_mode === 'kpi' ? 'kpi:'.$assignment->delegation_id : null,
            ];
            $isOperationalAct = ($activity['execution_mode'] ?? 'delivery') === 'operational';
            $serialized = $allTasks->map(function ($task) use ($assignment, $allTasks, $timeliness, $user, $asgnCoRows, $isOperationalAct, $preloadedSubsByTask): array {
                $children = $allTasks->where('parent_task_id', $task->id)->values();
                $selfConfirm = $this->selfConfirmable($task, $assignment);
                $taskCoIds = array_values(array_unique([
                    (int) $task->assignee_id,
                    ...$asgnCoRows->filter(fn ($row) => $row->task_id !== null && (int) $row->task_id === (int) $task->id)->pluck('user_id')->map(fn ($id) => (int) $id)->all(),
                ]));
                $hasAnySubmission = $preloadedSubsByTask->has($task->id) || $children->contains(fn ($c) => $preloadedSubsByTask->has($c->id));

                return [...(array) $task, 'weight' => (float) $task->weight, 'reported_progress' => app(WorkChangeController::class)->effectiveProgress($task, 'reported_progress'),
                    'co_owner_ids' => $taskCoIds,
                    'can_divide' => $this->canDivide($user, (int) $assignment->department_id),
                    'native_status' => $task->status, 'status' => app(WorkChangeController::class)->displayStatus($task),
                    'native_confirmed_progress' => (float) $task->confirmed_progress,
                    'native_reported_progress' => (float) $task->reported_progress,
                    'confirmed_progress' => app(WorkChangeController::class)->effectiveProgress($task),
                    'replacement' => app(WorkChangeController::class)->replacement((int) $task->id),
                    'timeliness' => $timeliness['tasks'][$task->id] ?? null,
                    'can_extend_deadline' => ! app(WorkChangeController::class)->fullyReplaced((int) $task->id) && $children->isEmpty() && $task->status !== 'approved' && (((int) $task->reviewer_id === $user && (int) $task->assignee_id !== $user) || $selfConfirm && (int) $task->assignee_id === $user),
                    'self_confirm' => $selfConfirm, 'reviewer_id' => $selfConfirm ? null : (int) $task->reviewer_id,
                    'children' => $children->map(fn ($child) => (object) [...(array) $child, 'confirmed_progress' => app(WorkChangeController::class)->effectiveProgress($child), 'timeliness' => $timeliness['tasks'][$child->id] ?? null]), 'has_children' => $children->isNotEmpty(),
                    'breakdown_locked' => (! $isOperationalAct && (float) $task->reported_progress > 0) || $hasAnySubmission,
                    'due_date' => $task->due_date ? substr((string) $task->due_date, 0, 10) : null,
                    'assignee_eligible' => $this->taskEligible($task, $assignment),
                ];
            });
            $hasReports = $hasReportsDepts->has((int) $assignment->department_id);
            $isManagerCoOwner = (int) $assignment->assignee_id === $user
                || $asgnCoRows->contains(fn ($row) => (int) $row->user_id === $user && $row->scope === 'assignment' && $row->recipient_role === 'manager');
            if ($isManagerCoOwner && ($this->membership($user, (int) $assignment->department_id, 'manager') || ($context['valid'] && $hasReports))) {
                $locked = (! $isOperationalAct && $allTasks->contains(fn ($task) => (float) $task->reported_progress > 0))
                    || $allTasks->contains(fn ($task) => $preloadedSubsByTask->has($task->id))
                    || $allTasks->contains(fn ($task) => $preloadedHandoffTaskIds->has((int) $task->id))
                    || $allTasks->whereNotNull('parent_task_id')->isNotEmpty();
                $managed[] = [...$parent, 'tasks' => $serialized->whereNull('parent_task_id')->values(), 'breakdown_locked' => $locked];
                $taskIds = [...$taskIds, ...$allTasks->pluck('id')->all()];
            }
            if (! $context['valid']) {
                continue;
            }
            foreach ($serialized as $task) {
                $isTaskOwner = (int) $task['assignee_id'] === $user || in_array($user, $task['co_owner_ids'] ?? [], true);
                if ($isTaskOwner && $task['assignee_eligible']) {
                    $wholeActivity = $this->isIncomingActivity((object) $task, $assignment);
                    if ($handoffTasks->has($task['id']) || $wholeActivity) {
                        $link = $handoffTasks->get($task['id']) ?? ['link_key' => null, 'valid' => true];
                        $children = $serialized->where('parent_task_id', $task['id'])->values();
                        $managed[] = [...$parent, 'id' => $task['id'], 'work_assignment_id' => $assignment->id, 'task_branch' => true,
                            'version' => (int) $task['version'], 'manager_id' => $user, 'assigned_by_id' => $task['manager_id'],
                            'linked_kpa_key' => $link['link_key'], 'tasks' => $children,
                            'delegation_id' => $handoffTasks->has($task['id']) ? $parent['delegation_id'] : null,
                            'reported_progress' => $task['reported_progress'], 'confirmed_progress' => $link['valid'] ? $task['confirmed_progress'] : 0,
                            'valid' => $link['valid'], 'due_date' => $task['due_date'], 'instructions' => $task['instructions'], 'timeliness' => $task['timeliness'],
                            'allocation_ready' => $children->isNotEmpty() && abs($children->sum('weight') - 1) < 0.00005,
                            'breakdown_locked' => $task['breakdown_locked'] || $children->contains(fn ($child) => $child['has_children'] || (! $isOperationalAct && (float) $child['reported_progress'] > 0))
                                || $children->contains(fn ($child) => $preloadedHandoffTaskIds->has((int) $child['id']))
                                || $children->contains(fn ($child) => $preloadedSubsByTask->has($child['id']))];
                        $taskIds = [...$taskIds, ...$children->pluck('id')->all()];
                        if (! $handoffTasks->has($task['id']) && ! $task['has_children']
                            && ((float) $task['reported_progress'] > 0 || $preloadedSubsByTask->has($task['id']))) {
                            $own[] = [...$task, 'parent' => $parent];
                        }
                    } else {
                        $own[] = [...$task, 'parent' => $parent];
                    }
                    $taskIds[] = $task['id'];
                }
                if (! $task['has_children'] && (int) $task['reviewer_id'] === $user && (int) $task['assignee_id'] !== $user && $task['assignee_eligible'] && $task['status'] === 'submitted') {
                    $reviews[] = [...$task, 'parent' => $parent];
                    $taskIds[] = $task['id'];
                }
                if (! $task['has_children'] && (int) $task['assignee_id'] !== $user && $task['assignee_eligible'] && ((int) $task['reviewer_id'] === $user || isset($subordinateDeptMap[(int) $task['assignee_id']][(int) $assignment->department_id]))) {
                    $supervisedTasks[] = [
                        ...$task,
                        'parent' => $parent,
                        'can_review' => (int) $task['reviewer_id'] === $user && $task['status'] === 'submitted',
                        'can_deduct' => true,
                    ];
                    $taskIds[] = $task['id'];
                }
            }
        }
        $departments = DB::table('department_memberships as m')->join('departments as d', 'd.id', '=', 'm.department_id')
            ->where('m.user_id', $user)->where('d.is_active', true)->get(['d.id', 'd.name', 'd.code', 'm.responsibility']);
        $employees = DB::table('reporting_relationships as r')->join('department_memberships as m', function ($join): void {
            $join->on('m.user_id', '=', 'r.user_id')->on('m.department_id', '=', 'r.department_id');
        })->join('users as u', 'u.id', '=', 'r.user_id')->join('departments as d', 'd.id', '=', 'r.department_id')
            ->where('r.manager_id', $user)->whereIn('m.responsibility', ['hof', 'manager', 'employee'])->where('u.is_active', true)->where('u.system_role', 'member')->where('d.is_active', true)
            ->orderBy('u.name')->get(['u.id', 'u.name', 'u.employee_number', 'u.designation', 'u.avatar_path', 'r.department_id', 'm.responsibility'])
            ->map(function ($row) {
                $row->avatar_url = ProfilePhotoController::url((int) $row->id, $row->avatar_path);
                unset($row->avatar_path);

                return $row;
            });
        $uniqueTaskIds = array_unique($taskIds);
        $rawSubmissions = collect($uniqueTaskIds)->flatMap(fn ($tid) => $preloadedSubsByTask->get($tid) ?? collect())->sortByDesc('id')->values();
        $submissionAttachments = EvidenceAttachmentController::forItems('task_submission', $rawSubmissions->pluck('id')->map(fn ($id) => (int) $id)->all());
        $submissions = $rawSubmissions->map(function ($submission) use ($submissionAttachments) {
            $copy = clone $submission;
            $copy->retain_timeliness = (bool) $copy->retain_timeliness;
            $copy->approved_score = $copy->approved_score !== null ? (float) $copy->approved_score : null;
            $copy->attachments = $submissionAttachments[(int) $copy->id] ?? [];

            return $copy;
        });
        $blockedByTask = $taskIds === [] ? collect() : DB::table('service_incidents as i')
            ->join('departments as d', 'd.id', '=', 'i.responsible_department_id')
            ->whereIn('i.blocked_task_id', array_unique($taskIds))
            ->whereNotIn('i.status', ['disputed'])
            ->orderByDesc('i.id')
            ->get(['i.id', 'i.blocked_task_id', 'i.title', 'i.status', 'i.severity', 'd.name as responsible_department_name'])
            ->groupBy('blocked_task_id');
        $alignmentCtrl = app(KpiAlignmentController::class);
        foreach ($own as &$taskItem) {
            $taskItem['blocked_incidents'] = ($blockedByTask->get($taskItem['id']) ?? collect())->values()->all();
            $pPlanId = (int) ($taskItem['parent']['plan_id'] ?? 0);
            $pKpiCode = (string) ($taskItem['parent']['kpi_code'] ?? '');
            $taskItem['aligned_to'] = ($pPlanId > 0 && $pKpiCode !== '' && (int) ($taskItem['parent']['owner_id'] ?? 0) === $user)
                ? $alignmentCtrl->parentAlignmentsForChild($pPlanId, $pKpiCode)
                : [];
        }
        unset($taskItem);
        $peopleIds = collect($managed)->flatMap(fn ($parent) => collect($parent['tasks'])->flatMap(fn ($t) => [$t['assignee_id'], ...($t['co_owner_ids'] ?? [])])->merge($parent['co_owner_ids'] ?? [])->push($parent['owner_id']))
            ->merge(collect($own)->flatMap(fn ($t) => [$t['reviewer_id'], $t['manager_id'], $t['assignee_id'], ...($t['co_owner_ids'] ?? [])]))
            ->merge(collect($reviews)->flatMap(fn ($t) => [$t['assignee_id'], ...($t['co_owner_ids'] ?? [])]))
            ->merge(collect($supervisedTasks)->flatMap(fn ($t) => [$t['assignee_id'], $t['reviewer_id'], ...($t['co_owner_ids'] ?? [])]))
            ->merge($subordinateIds)
            ->filter()->unique();
        $peopleIds = $peopleIds->merge(collect($delegatedKpis)->flatMap(fn ($kpi) => collect($kpi['activities'])->map(fn ($row) => $row['assignment']?->assignee_id)->push($kpi['delegation']->owner_id)))->filter()->unique();
        $peopleIds = $peopleIds->merge(collect($delegatedKpis)->pluck('forwarded_to_id'))->filter()->unique();
        $ownedPlans = DB::table('performance_plans')->where('owner_id', $user)->whereNotNull('published_revision')->orderByDesc('year')->get();
        $years = collect($managed)->pluck('year')->merge(collect($own)->pluck('parent.year'))
            ->merge(collect($supervisedTasks)->pluck('parent.year'))
            ->merge(collect($delegatedKpis)->pluck('year'))->merge($ownedPlans->pluck('year'))->filter()->unique();
        $personalScores = $years->mapWithKeys(fn ($year) => [
            (string) $year => app(PersonalAllocationController::class)->liveScore($user, (int) $year),
        ]);
        $supervisedScoreYear = (int) ($years->sortDesc()->first() ?: now()->year);
        $supervisedScores = collect($supervisedTasks)->pluck('assignee_id')->map(fn ($id) => (int) $id)->unique()
            ->mapWithKeys(function (int $subId) use ($supervisedScoreYear): array {
                $live = app(PersonalAllocationController::class)->liveScore($subId, $supervisedScoreYear);

                return [(string) $subId => $live['current'] ? round((float) $live['confirmed_completion'], 2) : null];
            });

        $plannedWork = [];
        $ownedPlanKpis = [];
        $alignmentsByParent = WorkReadCache::kpiAlignmentsByParent();
        foreach ($ownedPlans as $plan) {
            $planActivities = app(HofWorkController::class)->activities($plan);
            $seenKpis = [];
            foreach ($planActivities as $activity) {
                $kpiCode = (string) $activity['kpi_code'];
                if (! isset($seenKpis[$kpiCode])) {
                    $seenKpis[$kpiCode] = true;
                    $deptId = (int) $activity['department_id'];
                    $canEditAlign = $this->membership($user, $deptId, 'hof')
                        || $this->membership($user, $deptId, 'manager')
                        || $hasReportsDepts->has($deptId);
                    $links = $alignmentsByParent->get(((int) $plan->id).':'.$kpiCode) ?? collect();
                    $ownedPlanKpis[] = [
                        'plan_id' => (int) $plan->id,
                        'plan_code' => $plan->code,
                        'year' => (int) $plan->year,
                        'department_id' => $deptId,
                        'category' => $activity['kpa_category'] ?? 'General',
                        'kpa_code' => $activity['kpa_code'],
                        'kpa_title' => $activity['kpa_title'],
                        'kpi_code' => $kpiCode,
                        'kpi_title' => $activity['kpi_title'],
                        'weight_pct' => round((float) $activity['kpa_weight'] * (float) $activity['kpi_weight'] * 100, 2),
                        'own_progress' => round($alignmentCtrl->ownKpiProgress((int) $plan->id, $kpiCode), 2),
                        'effective_progress' => round($alignmentCtrl->effectiveKpiProgress((int) $plan->id, $kpiCode), 2),
                        'linked_count' => $links->count(),
                        'parent_own_weight' => $links->isNotEmpty() ? round((float) $links->first()->parent_own_weight, 4) : 0.0,
                        'aligned_to' => $alignmentCtrl->parentAlignmentsForChild((int) $plan->id, $kpiCode),
                        'can_edit_alignment' => $canEditAlign,
                    ];
                }
                if ($this->membership($user, $activity['department_id'], 'hof') || ! $this->activeMember($user, $activity['department_id'])) {
                    continue;
                }
                $assignment = $allAssignments->first(fn ($a) => (int) $a->plan_id === (int) $plan->id && $a->activity_code === $activity['activity_code']);
                if (! $assignment || ! $this->context($assignment, $plan)['valid']) {
                    $plannedWork[] = [...$activity, 'version' => (int) ($assignment->version ?? 0)];
                }
            }
        }
        $reviewers = DB::table('reporting_relationships as r')->join('users as u', 'u.id', '=', 'r.manager_id')
            ->where('r.user_id', $user)->where('u.is_active', true)->where('u.system_role', 'member')
            ->get(['u.id', 'u.name', 'r.department_id'])->filter(fn ($person) => $this->activeMember((int) $person->id, (int) $person->department_id))->values();

        return response()->json([
            'planned_work' => $plannedWork, 'plan_reviewers' => $reviewers,
            'owned_plan_kpis' => $ownedPlanKpis,
            'supervised_tasks' => $supervisedTasks,
            'supervised_scores' => $supervisedScores,
            'roles' => RequireDeliveryAccess::roles($request->user()), 'managed' => $managed, 'tasks' => $own, 'reviews' => $reviews,
            'employees' => $employees, 'departments' => $departments, 'submissions' => $submissions,
            'people' => DB::table('users')->whereIn('id', $peopleIds)->get(['id', 'name', 'employee_number', 'designation', 'avatar_path'])
                ->map(function ($row) {
                    $row->avatar_url = ProfilePhotoController::url((int) $row->id, $row->avatar_path);
                    unset($row->avatar_path);

                    return $row;
                }),
            'delegated_kpis' => $delegatedKpis,
            'personal_scores' => $personalScores,
        ]);
    }

    /** @return array<int, array<int, true>> Map of subordinate user_id => [department_id => true] */
    private function supervisedSubordinateDeptMap(int $managerId): array
    {
        return WorkReadCache::remember('delivery:subordinates-by-dept:'.$managerId, function () use ($managerId): array {
            $edges = WorkReadCache::reportingEdges();
            $memberships = WorkReadCache::allMemberships();
            $result = [];

            // Department-scoped BFS down reporting_relationships
            $deptIds = $edges->where('manager_id', $managerId)
                ->pluck('department_id')
                ->map(fn ($id) => (int) $id)
                ->unique()
                ->all();

            foreach ($deptIds as $deptId) {
                $deptEdges = $edges->filter(fn ($e) => (int) $e->department_id === $deptId);
                $queue = [$managerId];
                $visited = [$managerId => true];
                while ($queue !== []) {
                    $current = array_shift($queue);
                    foreach ($deptEdges->where('manager_id', $current) as $edge) {
                        $uid = (int) $edge->user_id;
                        if (! isset($visited[$uid]) && WorkReadCache::isActiveMember($uid, $deptId)) {
                            $visited[$uid] = true;
                            $result[$uid][$deptId] = true;
                            $queue[] = $uid;
                        }
                    }
                }
            }

            // Include department members strictly within departments where user is an active HOF
            foreach ($memberships->where('user_id', $managerId)->where('responsibility', 'hof') as $hofMem) {
                if (! (bool) $hofMem->dept_active || ! (bool) $hofMem->user_active) {
                    continue;
                }
                $deptId = (int) $hofMem->department_id;
                foreach ($memberships->where('department_id', $deptId) as $mem) {
                    $uid = (int) $mem->user_id;
                    if ($uid !== $managerId && (bool) $mem->user_active && $mem->system_role === 'member' && in_array($mem->responsibility, ['hof', 'manager', 'employee'], true)) {
                        $result[$uid][$deptId] = true;
                    }
                }
            }

            return $result;
        });
    }

    private function canSuperviseInDepartment(int $managerId, int $assigneeId, int $departmentId): bool
    {
        $map = $this->supervisedSubordinateDeptMap($managerId);

        return isset($map[$assigneeId][$departmentId]);
    }

    public function startPersonalWork(Request $request): JsonResponse
    {
        $data = $request->validate([
            'plan_id' => ['required', 'integer'], 'activity_code' => ['required', 'string', 'max:64'],
            'source_revision' => ['required', 'integer', 'min:1'], 'version' => ['required', 'integer', 'min:0'],
            'reviewer_id' => ['required', 'integer'],
        ]);
        DB::transaction(function () use ($request, $data): void {
            $plan = DB::table('performance_plans')->where('id', $data['plan_id'])->lockForUpdate()->first();
            $owner = $request->user()->id;
            abort_unless($plan && (int) $plan->owner_id === $owner, 403, 'Only the personal plan owner can start this work.');
            abort_unless((int) $plan->published_revision === (int) $data['source_revision'], 409, 'The published plan changed. Refresh first.');
            $activity = collect(app(HofWorkController::class)->activities($plan))->firstWhere('activity_code', $data['activity_code']);
            abort_unless($activity && $this->activeMember($owner, $activity['department_id']) && ! $this->membership($owner, $activity['department_id'], 'hof'), 422, 'Choose a current personal activity. HOFs assign work from their HOF workspace.');
            $reviewer = (int) $data['reviewer_id'];
            abort_unless($reviewer !== $owner && $this->activeMember($reviewer, $activity['department_id']) && $this->reports($owner, $reviewer, $activity['department_id']), 422, 'Choose an active reporting manager in this department.');
            $existing = DB::table('work_assignments')->where('plan_id', $plan->id)->where('activity_code', $activity['activity_code'])->lockForUpdate()->first();
            abort_unless((int) ($existing->version ?? 0) === (int) $data['version'], 409, 'This work changed. Refresh first.');
            abort_if($existing && $this->context($existing)['valid'], 409, 'This activity is already active. Open its tasks instead.');
            $assignment = app(HofWorkController::class)->writeAssignment($request, $plan, $activity, $owner, ['due_date' => $activity['due_date'], 'instructions' => $activity['notes']]);
            DB::table('delivery_tasks')->where('assignment_id', $assignment->id)->where('generation', $assignment->delivery_generation)->where('is_active', true)->whereNull('parent_task_id')->update(['reviewer_id' => $reviewer]);
        });

        return response()->json(['message' => 'Personal activity started. Your reporting manager will review completed work.']);
    }

    public function startAllPersonalWork(Request $request): JsonResponse
    {
        $data = $request->validate([
            'plan_id' => ['required', 'integer'],
            'reviewer_id' => ['required', 'integer'],
        ]);
        $started = 0;
        DB::transaction(function () use ($request, $data, &$started): void {
            $plan = DB::table('performance_plans')->where('id', $data['plan_id'])->lockForUpdate()->first();
            $owner = $request->user()->id;
            abort_unless($plan && (int) $plan->owner_id === $owner && $plan->published_revision !== null, 403, 'Only the personal plan owner can start this work.');
            $reviewer = (int) $data['reviewer_id'];
            $hofWork = app(HofWorkController::class);
            foreach ($hofWork->activities($plan) as $activity) {
                $deptId = (int) $activity['department_id'];
                if ($this->membership($owner, $deptId, 'hof') || ! $this->activeMember($owner, $deptId)) {
                    continue;
                }
                if ($reviewer === $owner || ! $this->activeMember($reviewer, $deptId) || ! $this->reports($owner, $reviewer, $deptId)) {
                    continue;
                }
                $existing = DB::table('work_assignments')->where('plan_id', $plan->id)->where('activity_code', $activity['activity_code'])->lockForUpdate()->first();
                if ($existing && $this->context($existing, $plan)['valid']) {
                    continue;
                }
                $assignment = $hofWork->writeAssignment($request, $plan, $activity, $owner, [
                    'due_date' => $activity['due_date'],
                    'instructions' => $activity['notes'],
                ]);
                DB::table('delivery_tasks')
                    ->where('assignment_id', $assignment->id)
                    ->where('generation', $assignment->delivery_generation)
                    ->where('is_active', true)
                    ->whereNull('parent_task_id')
                    ->update(['reviewer_id' => $reviewer]);
                $started++;
            }
        });

        return response()->json([
            'started_count' => $started,
            'message' => $started > 0 ? "Started {$started} personal activities for supervisor review." : 'All personal activities are already active.',
        ]);
    }

    public function breakdown(Request $request, int $assignment): JsonResponse
    {
        return $this->saveBreakdown($request, $assignment);
    }

    public function breakdownTask(Request $request, int $task): JsonResponse
    {
        $reference = DB::table('delivery_tasks')->find($task);
        abort_unless($reference, 404);

        return $this->saveBreakdown($request, (int) $reference->assignment_id, $task);
    }

    private function saveBreakdown(Request $request, int $assignment, ?int $parentTask = null): JsonResponse
    {
        $data = $request->validate([
            'version' => ['required', 'integer', 'min:1'], 'tasks' => ['required', 'array', 'min:1', 'max:50'],
            'tasks.*.id' => ['nullable', 'integer', 'min:1'], 'tasks.*.title' => ['required', 'string', 'max:500'],
            'tasks.*.assignee_id' => ['required', 'integer'], 'tasks.*.weight' => ['required', 'numeric', 'between:0.0001,1'],
            'tasks.*.work_kind' => ['sometimes', Rule::in(['task', 'activity'])],
            'tasks.*.due_date' => ['nullable', 'date_format:Y-m-d'], 'tasks.*.instructions' => ['nullable', 'string', 'max:2000'],
        ]);
        $weights = array_map(fn ($row) => round((float) $row['weight'], 4), $data['tasks']);
        if (abs(array_sum($weights) - 1) > 0.00005) {
            throw ValidationException::withMessages(['tasks' => 'Task weights within this activity must total 100%.']);
        }
        DB::transaction(function () use ($request, $data, $weights, $assignment, $parentTask): void {
            [$parent] = $this->lockAssignment($assignment);
            $branch = $parentTask ? DB::table('delivery_tasks')->where('id', $parentTask)->lockForUpdate()->first() : null;
            abort_unless(! $parentTask || ($branch && $this->taskEligible($branch, $parent)), 409, 'This task is no longer current.');
            $responsible = (int) ($branch?->assignee_id ?? $parent->assignee_id);
            abort_unless(($responsible === $request->user()->id && $this->canDivide($responsible, (int) $parent->department_id)) || RequirePlanningAccess::canManageWork($request->user(), (int) $parent->plan_id, (int) $parent->department_id), 403, 'Only the responsible manager, HOF or authorized department plan editor can divide this work.');
            $actor = $responsible;
            abort_unless((int) ($branch?->version ?? $parent->version) === (int) $data['version'], 409, 'This work changed. Refresh before saving.');
            $context = $this->context($parent);
            $isOperational = ($context['activity']['execution_mode'] ?? 'delivery') === 'operational';
            abort_if($branch && ((! $isOperational && (float) $branch->reported_progress > 0) || DB::table('task_submissions')->where('task_id', $branch->id)->exists()), 409, 'Work that has started cannot be divided again.');
            $existing = DB::table('delivery_tasks')->where('assignment_id', $assignment)->where('generation', $parent->delivery_generation)
                ->where('is_active', true)->where('parent_task_id', $parentTask)->get()->keyBy('id');
            abort_if($existing->contains(fn ($task) => $task->work_points !== null), 409, 'This activity uses ongoing work points. Use Manage work items to preserve its allocation history.');
            abort_if(DB::table('kpi_handoff_activities')->whereIn('task_id', $existing->keys())->exists(), 409, 'This activity belongs to a full KPI assignment. Continue in the receiving manager’s linked KPA.');
            abort_if(DB::table('work_replacements')->whereIn('task_id', $existing->keys()->when($parentTask !== null, fn ($ids) => $ids->push($parentTask)))->exists(), 409, 'Approved replacement work keeps its original task allocation and history.');
            abort_if(DB::table('delivery_tasks')->whereIn('parent_task_id', $existing->keys())->where('is_active', true)->exists(), 409, 'A team member has already divided this work. Update that branch directly.');
            abort_if((! $isOperational && $existing->contains(fn ($task) => (float) $task->reported_progress > 0)) || DB::table('task_submissions')->whereIn('task_id', $existing->keys())->exists(), 409, 'The task breakdown is locked after work starts. Ask the HOF to review the assignment if its scope must change.');
            $seen = [];
            foreach ($data['tasks'] as $index => $task) {
                $id = isset($task['id']) ? (int) $task['id'] : null;
                abort_if($id && (! $existing->has($id) || in_array($id, $seen, true)), 422, 'An existing task must belong to this activity and appear only once.');
                $assignee = (int) $task['assignee_id'];
                if ($assignee !== $actor && (! $this->activeMember($assignee, (int) $parent->department_id) || ! $this->reports($assignee, $actor, (int) $parent->department_id))) {
                    throw ValidationException::withMessages(['tasks' => 'Choose yourself or an active person reporting directly to you in this department.']);
                }
                $ancestor = $branch;
                while ($ancestor) {
                    abort_if($assignee !== $actor && (int) $ancestor->assignee_id === $assignee, 422, 'Work cannot be delegated back to an earlier owner.');
                    $ancestor = $ancestor->parent_task_id ? DB::table('delivery_tasks')->find($ancestor->parent_task_id) : null;
                }
                $kind = $id ? $existing[$id]->work_kind : ($task['work_kind'] ?? 'task');
                abort_if($kind === 'activity' && (count($data['tasks']) !== 1 || abs($weights[$index] - 1) > .00005), 422, 'A complete activity must be assigned at 100%.');
                $attributes = [
                    'work_kind' => $kind, 'title' => $task['title'], 'assignee_id' => (int) $task['assignee_id'],
                    'reviewer_id' => $assignee === $actor ? ($branch?->reviewer_id ?? ((int) $parent->owner_id === $actor && ! $this->membership($actor, (int) $parent->department_id, 'hof') ? (DB::table('delivery_tasks')->where('assignment_id', $parent->id)->where('generation', $parent->delivery_generation)->whereNull('parent_task_id')->where('assignee_id', $actor)->orderBy('id')->value('reviewer_id') ?? $parent->owner_id) : $parent->owner_id)) : $actor,
                    'weight' => $weights[$index], 'due_date' => $task['due_date'] ?? null, 'instructions' => $task['instructions'] ?? null,
                    'updated_at' => now(),
                ];
                if ($id) {
                    DB::table('delivery_tasks')->where('id', $id)->update([...$attributes, 'version' => $existing[$id]->version + 1]);
                } else {
                    $id = DB::table('delivery_tasks')->insertGetId([...$attributes, 'parent_task_id' => $parentTask, 'assignment_id' => $parent->id, 'generation' => $parent->delivery_generation, 'manager_id' => $actor, 'created_at' => now()]);
                }
                $seen[] = $id;
                if (! $request->attributes->get('full_kpi_forward') && (int) $task['assignee_id'] !== $request->user()->id && (! isset($task['id']) || (int) $existing[$id]->assignee_id !== (int) $task['assignee_id'] || $existing[$id]->title !== $task['title'] || $existing[$id]->due_date != ($task['due_date'] ?? null))) {
                    NotificationController::send((int) $task['assignee_id'], 'task-assigned:'.$id.':'.($existing[$id]->version ?? 0), 'assignment', 'Task assigned or updated: '.$task['title'], ['workspace' => 'delivery', 'page' => 'tasks', 'search' => $task['title']]);
                }
            }
            DB::table('delivery_tasks')->where('assignment_id', $parent->id)->where('generation', $parent->delivery_generation)->where('parent_task_id', $parentTask)->whereNotIn('id', $seen)->update(['is_active' => false, 'updated_at' => now()]);
            $context = $this->context($parent);
            if (($context['activity']['execution_mode'] ?? 'delivery') === 'operational') {
                app(ServiceIncidentController::class)->syncOperationalAssignment((int) $parent->id);
            } else {
                $this->rollup($parent);
            }
            $this->audit($request, 'tasks.allocated', 'Activity '.$parent->activity_code, ['parent_task_id' => $parentTask, 'tasks' => $data['tasks'], 'generation' => $parent->delivery_generation]);
        });

        return response()->json(['message' => 'Task breakdown saved.']);
    }

    public function lockTask(int $taskId): array
    {
        $reference = DB::table('delivery_tasks')->find($taskId);
        abort_unless($reference, 404);
        [$assignment] = $this->lockAssignment((int) $reference->assignment_id);
        $task = DB::table('delivery_tasks')->where('id', $taskId)->lockForUpdate()->first();
        abort_unless($task->is_active && (int) $task->generation === (int) $assignment->delivery_generation, 409, 'This task belongs to an earlier assignment cycle. Refresh your workspace.');
        abort_unless($this->allocationReady($assignment), 409, 'The manager must complete the 100% task allocation first.');
        abort_unless($this->taskEligible($task, $assignment), 409, 'The reporting relationship changed. Contact the person who assigned this work.');
        abort_if(app(WorkChangeController::class)->fullyReplaced($taskId), 409, 'This original task was replaced. Complete the approved extra work instead.');

        return [$task, $assignment];
    }

    /** Split 100% (1.0000) equally across $count people using exact basis points so the sum is always 1.0000. */
    public static function equalSplitWeights(int $count): array
    {
        $count = max(1, $count);
        $base = intdiv(10000, $count);
        $rem = 10000 - ($base * $count);
        $weights = [];
        for ($i = 0; $i < $count; $i++) {
            $weights[] = round(($base + ($i < $rem ? 1 : 0)) / 10000, 4);
        }

        return $weights;
    }

    /** Resolve per-user decimal weights summing to 1.0000 (auto-equal split when $customWeights is omitted). */
    public static function resolveSplitWeights(array $assignees, ?array $customWeights = null, string $errorKey = 'weights'): array
    {
        if ($customWeights === null || $customWeights === []) {
            $equal = self::equalSplitWeights(count($assignees));
            $map = [];
            foreach ($assignees as $idx => $uid) {
                $map[(int) $uid] = $equal[$idx];
            }

            return $map;
        }

        $map = [];
        foreach ($assignees as $uid) {
            $uidInt = (int) $uid;
            $raw = $customWeights[$uidInt] ?? $customWeights[(string) $uidInt] ?? null;
            if ($raw === null || ! is_numeric($raw)) {
                throw ValidationException::withMessages([$errorKey => 'Provide a valid % share for every selected person.']);
            }
            $val = round((float) $raw, 4);
            if ($val < 0.0001 || $val > 1.0) {
                throw ValidationException::withMessages([$errorKey => 'Each person’s % share must be between 0.01% and 100%.']);
            }
            $map[$uidInt] = $val;
        }

        $sum = array_sum($map);
        if (abs($sum - 1.0) > 0.0005) {
            throw ValidationException::withMessages([$errorKey => 'Selected people’s % shares must total exactly 100%.']);
        }
        $diff = round(1.0 - $sum, 4);
        if ($diff !== 0.0) {
            $firstUid = (int) $assignees[0];
            $map[$firstUid] = round($map[$firstUid] + $diff, 4);
        }

        return $map;
    }

    public function assignCoOwners(Request $request, int $assignment): JsonResponse
    {
        $data = $request->validate([
            'version' => ['required', 'integer', 'min:1'],
            'assignee_ids' => ['required', 'array', 'min:1', 'max:10'],
            'assignee_ids.*' => ['integer'],
            'weights' => ['sometimes', 'nullable', 'array'],
            'weights.*' => ['numeric', 'between:0.0001,1'],
            'parent_task_id' => ['nullable', 'integer', 'min:1'],
            'due_date' => ['nullable', 'date_format:Y-m-d'],
            'instructions' => ['nullable', 'string', 'max:2000'],
        ]);
        $assignees = array_values(array_unique(array_map('intval', $data['assignee_ids'])));
        $weightByUser = self::resolveSplitWeights($assignees, $data['weights'] ?? null, 'weights');

        DB::transaction(function () use ($request, $assignment, $data, $assignees, $weightByUser): void {
            [$parent] = $this->lockAssignment($assignment);
            $parentTaskId = isset($data['parent_task_id']) ? (int) $data['parent_task_id'] : null;
            $branch = $parentTaskId ? DB::table('delivery_tasks')->where('id', $parentTaskId)->lockForUpdate()->first() : null;
            abort_unless(! $parentTaskId || ($branch && (int) $branch->assignment_id === (int) $parent->id && $this->taskEligible($branch, $parent)), 409, 'This task is no longer current.');
            $user = (int) $request->user()->id;
            $isManagerCoOwner = (int) ($branch?->assignee_id ?? $parent->assignee_id) === $user
                || (! $branch && DB::table('assignment_co_owners')
                    ->where('work_assignment_id', $assignment)
                    ->where('scope', 'assignment')
                    ->where('user_id', $user)
                    ->where('recipient_role', 'manager')
                    ->exists());
            $canPlanManage = RequirePlanningAccess::canManageWork($request->user(), (int) $parent->plan_id, (int) $parent->department_id);
            abort_unless(($isManagerCoOwner && $this->canDivide($user, (int) $parent->department_id)) || $canPlanManage, 403, 'Only the responsible manager or co-owner can assign this activity.');
            abort_unless((int) ($branch?->version ?? $parent->version) === (int) $data['version'], 409, 'This work changed. Refresh before saving.');

            $actor = ($canPlanManage && ! $isManagerCoOwner)
                ? (int) ($branch?->assignee_id ?? $parent->assignee_id)
                : $user;
            foreach ($assignees as $uid) {
                if ($uid !== $actor && (! $this->activeMember($uid, (int) $parent->department_id) || ! $this->reports($uid, $actor, (int) $parent->department_id))) {
                    throw ValidationException::withMessages(['assignee_ids' => 'Choose yourself or active people reporting directly to you in this department.']);
                }
                $ancestor = $branch;
                while ($ancestor) {
                    abort_if($uid !== $actor && (int) $ancestor->assignee_id === $uid, 422, 'Work cannot be delegated back to an earlier owner.');
                    $ancestor = $ancestor->parent_task_id ? DB::table('delivery_tasks')->find($ancestor->parent_task_id) : null;
                }
            }

            $context = $this->context($parent);
            $isOperational = ($context['activity']['execution_mode'] ?? 'delivery') === 'operational';
            abort_if($branch && ((! $isOperational && (float) $branch->reported_progress > 0) || DB::table('task_submissions')->where('task_id', $branch->id)->exists()), 409, 'Work that has started cannot be reassigned.');

            $existingTasks = DB::table('delivery_tasks')
                ->where('assignment_id', $parent->id)
                ->where('generation', $parent->delivery_generation)
                ->where('parent_task_id', $parentTaskId)
                ->where('is_active', true)
                ->orderBy('id')
                ->get();
            $existingIds = $existingTasks->pluck('id')->all();
            if ($existingIds !== []) {
                abort_if($existingTasks->contains(fn ($t) => $t->work_points !== null), 409, 'This activity uses ongoing work points.');
                abort_if(DB::table('kpi_handoff_activities')->whereIn('task_id', $existingIds)->exists(), 409, 'This activity belongs to a full KPI assignment. Continue in the receiving manager’s linked KPA.');
                abort_if(DB::table('work_replacements')->whereIn('task_id', $existingIds)->exists(), 409, 'Approved replacement work keeps its original task allocation and history.');
                abort_if(DB::table('delivery_tasks')->whereIn('parent_task_id', $existingIds)->where('is_active', true)->exists(), 409, 'A team member has already divided this work. Update that branch directly.');
                abort_if((! $isOperational && $existingTasks->contains(fn ($t) => (float) $t->reported_progress > 0)) || DB::table('task_submissions')->whereIn('task_id', $existingIds)->exists(), 409, 'Activity owners and % shares are locked after work starts or is submitted.');
            }

            $title = mb_substr($branch?->title ?? ($context['activity']['activity'] ?? $parent->activity_code), 0, 500);
            $selfReviewerId = $branch?->reviewer_id
                ?? ((int) $parent->owner_id === $actor && ! $this->membership($actor, (int) $parent->department_id, 'hof')
                    ? (DB::table('delivery_tasks')->where('assignment_id', $parent->id)->where('generation', $parent->delivery_generation)->whereNull('parent_task_id')->where('assignee_id', $actor)->orderBy('id')->value('reviewer_id') ?? $parent->owner_id)
                    : $parent->owner_id);

            $existingByAssignee = $existingTasks->keyBy('assignee_id');
            $keptIds = [];
            $splitCount = count($assignees);

            foreach ($assignees as $uid) {
                $weight = $weightByUser[$uid];
                $reviewerId = $uid === $actor ? (int) $selfReviewerId : $actor;
                $workKind = ($uid !== $actor && $this->membership($uid, (int) $parent->department_id, 'manager')) || $splitCount === 1
                    ? 'activity'
                    : 'task';
                $existingRow = $existingByAssignee->get($uid);
                $sharePctLabel = rtrim(rtrim(number_format($weight * 100, 2, '.', ''), '0'), '.').'%';

                if ($existingRow) {
                    $taskId = (int) $existingRow->id;
                    DB::table('delivery_tasks')->where('id', $taskId)->update([
                        'work_kind' => $workKind,
                        'title' => $title,
                        'assignee_id' => $uid,
                        'reviewer_id' => $reviewerId,
                        'weight' => $weight,
                        'due_date' => $data['due_date'] ?? $existingRow->due_date,
                        'instructions' => $data['instructions'] ?? $existingRow->instructions,
                        'version' => $existingRow->version + 1,
                        'updated_at' => now(),
                    ]);
                    $keptIds[] = $taskId;
                    if ($uid !== $actor && abs((float) $existingRow->weight - $weight) > 0.00005) {
                        NotificationController::send($uid, 'task-split:'.$taskId.':'.$uid.':'.($existingRow->version + 1), 'assignment', 'Activity share updated ('.$sharePctLabel.'): '.$title, ['workspace' => 'delivery', 'page' => 'tasks', 'search' => $title]);
                    }
                } else {
                    $taskId = DB::table('delivery_tasks')->insertGetId([
                        'parent_task_id' => $parentTaskId,
                        'assignment_id' => $parent->id,
                        'generation' => $parent->delivery_generation,
                        'manager_id' => $actor,
                        'work_kind' => $workKind,
                        'title' => $title,
                        'assignee_id' => $uid,
                        'reviewer_id' => $reviewerId,
                        'weight' => $weight,
                        'status' => $isOperational ? 'approved' : 'not_started',
                        'reported_progress' => $isOperational ? 100 : 0,
                        'confirmed_progress' => $isOperational ? 100 : 0,
                        'due_date' => $data['due_date'] ?? $parent->due_date,
                        'instructions' => $data['instructions'] ?? $parent->instructions,
                        'created_at' => now(),
                        'updated_at' => now(),
                    ]);
                    $keptIds[] = $taskId;
                    if ($uid !== $actor) {
                        $shareText = $splitCount > 1 ? ' ('.$sharePctLabel.' individual share)' : '';
                        NotificationController::send($uid, 'task-split:'.$taskId.':'.$uid.':1', 'assignment', 'Activity assigned'.$shareText.': '.$title, ['workspace' => 'delivery', 'page' => 'tasks', 'search' => $title]);
                    }
                }
            }

            $removedIds = array_values(array_diff($existingIds, $keptIds));
            if ($removedIds !== []) {
                abort_if(
                    DB::table('service_incidents')->whereIn('target_task_id', $removedIds)->where('status', 'closed')->where('deduction_pct', '>', 0)->exists(),
                    409,
                    'Cannot remove an assignee who already has a recorded performance deduction on this activity.'
                );
                DB::table('delivery_tasks')
                    ->whereIn('id', $removedIds)
                    ->update(['is_active' => false, 'updated_at' => now()]);
            }

            // Clear legacy shared task co-owner links: each person now owns their own individual task & submission.
            $allAffectedTaskIds = array_values(array_unique([...$existingIds, ...$keptIds]));
            if ($allAffectedTaskIds !== []) {
                DB::table('assignment_co_owners')
                    ->where('work_assignment_id', $parent->id)
                    ->where('scope', 'task')
                    ->whereIn('task_id', $allAffectedTaskIds)
                    ->delete();
            }

            if ($isOperational) {
                app(ServiceIncidentController::class)->syncOperationalAssignment((int) $parent->id);
            } else {
                $this->rollup($parent);
            }
            $this->audit($request, 'tasks.split_assigned', 'Activity '.$parent->activity_code, [
                'parent_task_id' => $parentTaskId,
                'task_ids' => $keptIds,
                'assignee_ids' => $assignees,
                'weights' => $weightByUser,
            ]);
        });

        return response()->json([
            'message' => count($assignees) > 1
                ? 'Activity split among '.count($assignees).' people with individual tasks and % shares.'
                : 'Activity owner saved.',
        ]);
    }

    private function isTaskCoOwner(object $task, object $assignment, int $userId): bool
    {
        if ((int) $task->assignee_id === $userId) {
            return true;
        }

        return DB::table('assignment_co_owners')
            ->where('work_assignment_id', $assignment->id)
            ->where('user_id', $userId)
            ->where('task_id', $task->id)
            ->exists();
    }

    private function taskCoOwnerIds(object $task, object $assignment): array
    {
        $ids = DB::table('assignment_co_owners')
            ->where('work_assignment_id', $assignment->id)
            ->where('task_id', $task->id)
            ->pluck('user_id')
            ->map(fn ($id) => (int) $id)
            ->all();

        return array_values(array_unique([(int) $task->assignee_id, ...$ids]));
    }

    public function progress(Request $request, int $task): JsonResponse
    {
        $data = $request->validate(['version' => ['required', 'integer', 'min:1'], 'reported_progress' => ['required', 'numeric', 'between:0,100'], 'progress_note' => ['required', 'string', 'max:2000']]);
        DB::transaction(function () use ($request, $data, $task): void {
            [$record, $assignment] = $this->lockTask($task);
            abort_if(DB::table('delivery_tasks')->where('parent_task_id', $task)->where('is_active', true)->exists(), 409, 'Progress for divided work is calculated from its child tasks.');
            abort_unless($this->isTaskCoOwner($record, $assignment, (int) $request->user()->id), 403, 'You can update only your own tasks.');
            $this->requirePersonalTask($record, $assignment);
            abort_unless((int) $record->version === (int) $data['version'], 409, 'This task changed. Refresh before saving.');
            abort_if(in_array($record->status, ['submitted', 'approved'], true), 409, 'Submitted or approved work cannot be edited.');
            DB::table('delivery_tasks')->where('id', $task)->update(['reported_progress' => round((float) $data['reported_progress'], 2), 'progress_note' => $data['progress_note'], 'status' => $record->status === 'needs_changes' ? 'needs_changes' : 'in_progress', 'version' => $record->version + 1, 'updated_at' => now()]);
            $this->rollup($assignment);
            $this->audit($request, 'task.progress', 'Task '.$task, $data);
        });

        return response()->json(['message' => 'Reported progress saved. Record completion evidence when this work is finished.']);
    }

    public function submit(Request $request, int $task): JsonResponse
    {
        EvidenceAttachmentController::validateRequest($request);
        $data = $request->validate(['version' => ['required', 'integer', 'min:1'], 'evidence' => ['required', 'string', 'max:5000'], 'evidence_url' => ['nullable', 'url:http,https', 'max:2000']]);
        $selfConfirmed = DB::transaction(function () use ($request, $data, $task): bool {
            [$record, $assignment] = $this->lockTask($task);
            abort_if(DB::table('delivery_tasks')->where('parent_task_id', $task)->where('is_active', true)->exists(), 409, 'Complete the child tasks to finish this work.');
            abort_unless($this->isTaskCoOwner($record, $assignment, (int) $request->user()->id), 403, 'You can submit only your own tasks.');
            $this->requirePersonalTask($record, $assignment);
            abort_unless((int) $record->version === (int) $data['version'], 409, 'This task changed. Refresh before submitting.');
            $selfConfirm = $this->selfConfirmable($record, $assignment);
            abort_if($record->status === 'approved' || ($record->status === 'submitted' && ! $selfConfirm), 409, 'This task is already submitted or approved.');
            if ($selfConfirm) {
                DB::table('task_submissions')->where('task_id', $task)->where('decision', 'pending')->update(['decision' => 'superseded']);
            }
            $previous = DB::table('task_submissions')->where('task_id', $task)->orderByDesc('id')->first();
            $basis = $previous && $previous->decision === 'needs_changes' && $previous->retain_timeliness
                ? ($previous->timeliness_submitted_at ?? $previous->submitted_at) : now();
            $submissionId = DB::table('task_submissions')->insertGetId([
                'task_id' => $task, 'submitted_by' => $request->user()->id, 'evidence' => $data['evidence'],
                'evidence_url' => $data['evidence_url'] ?? null, 'submitted_at' => now(),
                'timeliness_submitted_at' => $basis, 'timeliness_due_date' => app(TimelinessController::class)->effectiveDue($record, $assignment),
                'decision' => $selfConfirm ? 'approved' : 'pending',
                'approved_score' => $selfConfirm ? 100.0 : null,
                'reviewed_by' => null, 'reviewed_at' => $selfConfirm ? now() : null,
                'review_note' => $selfConfirm ? 'Completion confirmed by the HOF.' : null,
            ]);
            EvidenceAttachmentController::storeFiles($request, 'task_submission', $submissionId);
            $selfConfirmedProgress = 0.0;
            if ($selfConfirm) {
                $deductions = (float) DB::table('service_incidents')
                    ->where('work_assignment_id', $assignment->id)
                    ->where('status', 'closed')
                    ->where(fn ($query) => $query->whereNull('target_task_id')->orWhere('target_task_id', $task))
                    ->sum('deduction_pct');
                $selfConfirmedProgress = max(0.0, round(100.0 - $deductions, 2));
            }
            DB::table('delivery_tasks')->where('id', $task)->update([
                'status' => $selfConfirm ? 'approved' : 'submitted', 'reported_progress' => 100,
                'confirmed_progress' => $selfConfirmedProgress,
                'version' => $record->version + 1, 'updated_at' => now(),
            ]);
            $this->rollup($assignment);
            $this->audit($request, $selfConfirm ? 'task.confirmed' : 'task.submitted', 'Task '.$task, ['evidence' => $data['evidence'], 'evidence_url' => $data['evidence_url'] ?? null]);
            if (! $selfConfirm) {
                NotificationController::send((int) $record->reviewer_id, 'submitted:'.$task.':'.$record->version, 'submission', 'Work awaits your review: '.$record->title, ['workspace' => 'delivery', 'page' => 'reviews', 'task_id' => $task, 'submission_id' => $submissionId, 'search' => $record->title]);
            }

            return $selfConfirm;
        });

        return response()->json(['message' => $selfConfirmed ? 'HOF completion confirmed. Weighted progress recalculated.' : 'Work submitted for review.']);
    }

    public function review(Request $request, int $submission): JsonResponse
    {
        $data = $request->validate([
            'version' => ['required', 'integer', 'min:1'],
            'decision' => ['required', Rule::in(['approved', 'needs_changes'])],
            'approved_score' => ['nullable', 'numeric', 'between:0,100'],
            'review_note' => ['required_if:decision,needs_changes', 'nullable', 'string', 'max:2000'],
            'correction_type' => ['sometimes', Rule::in(['incomplete', 'clarification'])],
        ]);
        $approvedScore = $data['decision'] === 'approved'
            ? (isset($data['approved_score']) ? round((float) $data['approved_score'], 2) : 100.0)
            : null;
        if ($data['decision'] === 'approved' && $approvedScore < 100.0 && trim((string) ($data['review_note'] ?? '')) === '') {
            throw ValidationException::withMessages(['review_note' => 'Provide a supervisor reason when approving below 100%.']);
        }
        DB::transaction(function () use ($request, $data, $submission, $approvedScore): void {
            $reference = DB::table('task_submissions')->find($submission);
            abort_unless($reference, 404);
            [$task, $assignment] = $this->lockTask((int) $reference->task_id);
            abort_if($this->selfConfirmable($task, $assignment), 403, 'HOF work is confirmed by its owner.');
            abort_unless((int) $task->reviewer_id === $request->user()->id && ! $this->isTaskCoOwner($task, $assignment, (int) $request->user()->id), 403, 'Only the designated reviewer can review this work. Self-approval is not allowed.');
            $latest = DB::table('task_submissions')->where('task_id', $task->id)->orderByDesc('id')->first();
            abort_unless((int) $task->version === (int) $data['version'] && $task->status === 'submitted' && (int) $latest->id === $submission && $latest->decision === 'pending', 409, 'This submission has changed or has already been reviewed.');
            DB::table('task_submissions')->where('id', $submission)->update([
                'decision' => $data['decision'],
                'approved_score' => $approvedScore,
                'retain_timeliness' => $data['decision'] === 'needs_changes' && ($data['correction_type'] ?? 'incomplete') === 'clarification',
                'reviewed_by' => $request->user()->id,
                'review_note' => $data['review_note'] ?? null,
                'reviewed_at' => now(),
            ]);
            $netConfirmed = 0.0;
            if ($data['decision'] === 'approved') {
                $deductions = (float) DB::table('service_incidents')
                    ->where('work_assignment_id', $assignment->id)
                    ->where('status', 'closed')
                    ->where(fn ($query) => $query->whereNull('target_task_id')->orWhere('target_task_id', $task->id))
                    ->sum('deduction_pct');
                $netConfirmed = max(0.0, round($approvedScore - $deductions, 2));
            }
            DB::table('delivery_tasks')->where('id', $task->id)->update([
                'status' => $data['decision'],
                'confirmed_progress' => $netConfirmed,
                'version' => $task->version + 1,
                'updated_at' => now(),
            ]);
            $this->rollup($assignment);
            $this->audit($request, 'task.reviewed', 'Task '.$task->id, ['submission_id' => $submission, 'approved_score' => $approvedScore, ...$data]);
            $notePrefix = $data['decision'] === 'approved'
                ? ($approvedScore < 100.0 ? 'Work approved at '.$approvedScore.'%: ' : 'Work approved: ')
                : 'Changes requested: ';
            foreach ($this->taskCoOwnerIds($task, $assignment) as $recipientId) {
                if ($recipientId !== (int) $request->user()->id) {
                    NotificationController::send($recipientId, 'reviewed:'.$submission.':'.$recipientId, $data['decision'], $notePrefix.$task->title, ['workspace' => 'delivery', 'page' => 'tasks', 'search' => $task->title]);
                }
            }
        });

        return response()->json(['message' => 'Review decision saved.']);
    }

    public function supervisorScore(Request $request, int $task): JsonResponse
    {
        $user = $request->user();
        abort_unless($user && $user->is_active && $user->system_role === 'member', 403);
        $data = $request->validate([
            'score' => ['required', 'numeric', 'between:0,100'],
            'reason' => ['nullable', 'string', 'max:2000'],
            'version' => ['sometimes', 'integer', 'min:1'],
        ]);
        $newScore = round((float) $data['score'], 2);
        $note = trim((string) ($data['reason'] ?? ''));

        DB::transaction(function () use ($request, $user, $task, $data, $newScore, $note): void {
            [$record, $assignment] = $this->lockTask($task);
            if (isset($data['version'])) {
                abort_unless((int) $record->version === (int) $data['version'], 409, 'This task changed. Refresh before updating marks.');
            }
            abort_if(DB::table('delivery_tasks')->where('parent_task_id', $task)->where('is_active', true)->exists(), 409, 'Update marks on individual subtasks.');
            abort_if($this->isTaskCoOwner($record, $assignment, (int) $user->id), 403, 'You cannot update marks on your own task.');
            $authorized = (int) $record->reviewer_id === (int) $user->id
                || $this->canSuperviseInDepartment((int) $user->id, (int) $record->assignee_id, (int) $assignment->department_id);
            abort_unless($authorized, 403, 'Only the assignee’s supervisor or department HOF can update task marks.');

            $priorTimeliness = DB::table('task_submissions')
                ->where('task_id', $task)
                ->whereNotNull('timeliness_submitted_at')
                ->orderByDesc('id')
                ->value('timeliness_submitted_at');

            DB::table('task_submissions')
                ->where('task_id', $task)
                ->where('decision', 'pending')
                ->update(['decision' => 'superseded']);

            $submissionId = DB::table('task_submissions')->insertGetId([
                'task_id' => $task,
                'submitted_by' => (int) $record->assignee_id,
                'evidence' => $note !== '' ? 'Supervisor score update: '.$note : 'Supervisor updated marks to '.$newScore.'%.',
                'evidence_url' => null,
                'submitted_at' => now(),
                'timeliness_submitted_at' => $priorTimeliness ?: now(),
                'timeliness_due_date' => app(TimelinessController::class)->effectiveDue($record, $assignment),
                'decision' => 'approved',
                'approved_score' => $newScore,
                'reviewed_by' => (int) $user->id,
                'reviewed_at' => now(),
                'review_note' => $note !== '' ? $note : null,
            ]);

            $context = $this->context($assignment);
            $isOperational = ($context['activity']['execution_mode'] ?? 'delivery') === 'operational';
            $nextStatus = $newScore >= 100.0 ? 'approved' : ($newScore > 0 ? 'in_progress' : 'assigned');
            $nextReported = $isOperational ? $newScore : max((float) $record->reported_progress, $newScore);

            DB::table('delivery_tasks')->where('id', $task)->update([
                'status' => $nextStatus,
                'reported_progress' => $nextReported,
                'confirmed_progress' => $newScore,
                'version' => $record->version + 1,
                'updated_at' => now(),
            ]);

            $this->rollup($assignment);
            $this->audit($request, 'supervisor.score_updated', 'Task '.$task, [
                'task_id' => $task,
                'assignee_id' => (int) $record->assignee_id,
                'previous_score' => (float) $record->confirmed_progress,
                'new_score' => $newScore,
                'reason' => $note !== '' ? $note : null,
                'submission_id' => $submissionId,
            ]);

            foreach ($this->taskCoOwnerIds($record, $assignment) as $recipientId) {
                if ($recipientId !== (int) $user->id) {
                    NotificationController::send(
                        $recipientId,
                        'supervisor-score:'.$submissionId.':'.$recipientId,
                        'approved',
                        'Supervisor updated marks to '.$newScore.'%: '.$record->title,
                        ['workspace' => 'delivery', 'page' => 'tasks', 'task_id' => $task, 'search' => $record->title]
                    );
                }
            }
        });

        return response()->json(['message' => 'Task marks updated to '.$newScore.'%.', 'score' => $newScore]);
    }

    public function extendDeadline(Request $request, int $task): JsonResponse
    {
        $data = $request->validate(['version' => ['required', 'integer', 'min:1'], 'due_date' => ['required', 'date_format:Y-m-d'], 'reason' => ['required', 'string', 'max:1000']]);
        DB::transaction(function () use ($request, $task, $data): void {
            [$record, $assignment] = $this->lockTask($task);
            $selfConfirm = $this->selfConfirmable($record, $assignment);
            abort_unless(((int) $record->reviewer_id === $request->user()->id && (int) $record->assignee_id !== $request->user()->id)
                || ($selfConfirm && (int) $record->assignee_id === $request->user()->id), 403, 'Only the assigning reviewer can approve a deadline extension.');
            abort_unless((int) $record->version === (int) $data['version'], 409, 'This task changed. Refresh before extending its deadline.');
            abort_if($record->status === 'approved', 409, 'Completed work keeps its recorded deadline and timeliness.');
            abort_if(DB::table('delivery_tasks')->where('parent_task_id', $task)->where('is_active', true)->exists(), 409, 'Extend deadlines on individual subtasks.');
            $previous = app(TimelinessController::class)->effectiveDue($record, $assignment);
            if (! $previous || $data['due_date'] <= $previous) {
                throw ValidationException::withMessages(['due_date' => 'Choose a date later than the current deadline.']);
            }
            DB::table('delivery_tasks')->where('id', $task)->update(['due_date' => $data['due_date'], 'version' => $record->version + 1, 'updated_at' => now()]);
            DB::table('task_submissions')->where('task_id', $task)->where('decision', 'pending')->update(['timeliness_due_date' => $data['due_date']]);
            $this->audit($request, 'task.deadline_extended', 'Task '.$task, ['previous_due_date' => $previous, 'due_date' => $data['due_date'], 'reason' => $data['reason']]);
            NotificationController::send((int) $record->assignee_id, 'deadline:'.$task.':'.$record->version, 'deadline', 'Deadline extended: '.$record->title, ['workspace' => 'delivery', 'page' => 'tasks', 'task_id' => $task]);
        });

        return response()->json(['message' => 'Deadline extension approved and recorded.']);
    }

    public function rollup(object $assignment): void
    {
        $allTasks = DB::table('delivery_tasks')->where('assignment_id', $assignment->id)
            ->where('generation', $assignment->delivery_generation)->where('is_active', true)->orderByDesc('id')->get();
        foreach ($allTasks as $task) {
            $children = $allTasks->where('parent_task_id', $task->id);
            if ($children->isEmpty()) {
                continue;
            }
            $ready = abs($children->sum('weight') - 1) < 0.00005
                && ! $children->contains(fn ($child) => ! $this->taskEligible($child, $assignment));
            $task->reported_progress = $ready ? round($children->sum(fn ($child) => (float) $child->weight * app(WorkChangeController::class)->effectiveProgress($child, 'reported_progress')), 2) : 0;
            $task->confirmed_progress = $ready ? round($children->sum(fn ($child) => (float) $child->weight * app(WorkChangeController::class)->effectiveProgress($child)), 2) : 0;
            DB::table('delivery_tasks')->where('id', $task->id)->update([
                'reported_progress' => $task->reported_progress, 'confirmed_progress' => $task->confirmed_progress,
                'status' => $task->confirmed_progress === 100.0 ? 'approved' : 'in_progress',
                'version' => $task->version + 1, 'updated_at' => now(),
            ]);
        }
        $tasks = $this->currentTasks($assignment);
        $ready = $tasks->isNotEmpty() && abs($tasks->sum('weight') - 1) < 0.00005;
        $context = $this->context($assignment);
        $isOperational = ($context['activity']['execution_mode'] ?? 'delivery') === 'operational';
        if ($isOperational && $tasks->isEmpty()) {
            $deductions = (float) DB::table('service_incidents')
                ->where('work_assignment_id', $assignment->id)
                ->where('status', 'closed')
                ->sum('deduction_pct');
            $baseline = max(0.0, round(100.0 - $deductions, 2));
            DB::table('work_assignments')->where('id', $assignment->id)->update([
                'reported_progress' => $baseline,
                'confirmed_progress' => $baseline,
                'version' => $assignment->version + 1, 'updated_at' => now(),
            ]);

            return;
        }
        DB::table('work_assignments')->where('id', $assignment->id)->update([
            'reported_progress' => $ready ? round($tasks->sum(fn ($task) => (float) $task->weight * app(WorkChangeController::class)->effectiveProgress($task, 'reported_progress')), 2) : 0,
            'confirmed_progress' => $ready ? round($tasks->sum(fn ($task) => (float) $task->weight * app(WorkChangeController::class)->effectiveProgress($task)), 2) : 0,
            'version' => $assignment->version + 1, 'updated_at' => now(),
        ]);
    }

    private function audit(Request $request, string $action, string $subject, array $after): void
    {
        DB::table('admin_activity')->insert(['actor_id' => $request->user()->id, 'action' => $action, 'subject' => $subject, 'after_data' => json_encode($after), 'created_at' => now()]);
    }
}
