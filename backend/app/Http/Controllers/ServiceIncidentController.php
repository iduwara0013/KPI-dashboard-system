<?php

namespace App\Http\Controllers;

use App\Http\Middleware\RequirePlanningAccess;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class ServiceIncidentController extends Controller
{
    public function workspace(Request $request): JsonResponse
    {
        $user = $request->user();
        abort_unless($user && $user->is_active, 403);

        $departments = DB::table('departments')->where('is_active', true)->orderBy('name')->get(['id', 'name', 'code']);
        $deptNames = $departments->pluck('name', 'id');
        $people = DB::table('users')->get(['id', 'name', 'employee_number', 'designation'])->keyBy('id');

        $userDepts = DB::table('department_memberships')->where('user_id', $user->id)->get();
        $userDeptIds = $userDepts->pluck('department_id')->map(fn ($id) => (int) $id)->all();
        $hofDeptIds = $userDepts->where('responsibility', 'hof')->pluck('department_id')->map(fn ($id) => (int) $id)->all();
        $managerOrHofDeptIds = $userDepts->whereIn('responsibility', ['hof', 'manager'])->pluck('department_id')->map(fn ($id) => (int) $id)->all();
        $editorDeptIds = RequirePlanningAccess::canEdit($user) ? RequirePlanningAccess::departmentIds($user)->all() : [];
        $isGlobalViewer = in_array($user->system_role, ['super_admin', 'md'], true);

        // All active assignments for operational/service reporting and supervisor deductions
        $assignments = [];
        $assignmentMap = [];
        $allTasksByAsgn = WorkReadCache::activeTasksByAssignment()->map(fn ($group) => $group->sortBy('id')->values());
        $allTasksById = WorkReadCache::activeTasksById();
        $allAssignmentsByPlan = WorkReadCache::remember('alloc:work-assignments-by-id', fn () => DB::table('work_assignments')->get()->keyBy('id'))
            ->groupBy('plan_id');
        foreach (DB::table('performance_plans')->whereNotNull('published_revision')->orderByDesc('year')->get() as $plan) {
            $planAssignments = ($allAssignmentsByPlan->get($plan->id) ?? collect())->keyBy('activity_code');
            foreach (app(HofWorkController::class)->activities($plan) as $act) {
                $asgn = $planAssignments->get($act['activity_code']);
                if (! $asgn) {
                    continue;
                }
                $asgnTasks = ($allTasksByAsgn->get($asgn->id) ?? collect())
                    ->filter(fn ($t) => (int) $t->generation === (int) $asgn->delivery_generation)
                    ->values();
                $parentIds = $asgnTasks->pluck('parent_task_id')->filter()->map(fn ($id) => (int) $id)->flip();
                $leafTasks = $asgnTasks->filter(fn ($t) => ! $parentIds->has((int) $t->id))->values();
                $targetTasks = $leafTasks->map(function ($t) use ($people, $user, $asgn, $hofDeptIds): array {
                    $person = $people->get($t->assignee_id);

                    return [
                        'task_id' => (int) $t->id,
                        'assignee_id' => (int) $t->assignee_id,
                        'assignee_name' => $person?->name ?? 'Assigned owner',
                        'assignee_epf' => $person?->employee_number ?? '',
                        'weight_pct' => round((float) $t->weight * 100, 2),
                        'confirmed_progress' => round((float) $t->confirmed_progress, 2),
                        'status' => $t->status,
                        'can_supervise' => $this->canSupervise((int) $user->id, (int) $t->assignee_id, (int) $asgn->department_id, $hofDeptIds),
                    ];
                })->all();
                $firstLeaf = $leafTasks->first();
                $effectiveAssigneeId = (int) ($firstLeaf?->assignee_id ?? $asgn->assignee_id);
                $assignee = $people->get($effectiveAssigneeId) ?? $people->get($asgn->assignee_id);
                $assigneeDisplayName = count($targetTasks) > 1
                    ? $targetTasks[0]['assignee_name'].' + '.(count($targetTasks) - 1).' more'
                    : ($assignee?->name ?? 'Assigned owner');
                $canSuperviseAny = $this->canSuperviseAssignment((int) $user->id, $asgn, $hofDeptIds)
                    || collect($targetTasks)->contains(fn ($t) => $t['can_supervise']);
                $visibleTargetTasks = $isGlobalViewer
                    ? $targetTasks
                    : ($canSuperviseAny
                        ? array_values(array_filter($targetTasks, fn ($t) => $t['can_supervise'] || $this->canSuperviseAssignment((int) $user->id, $asgn, $hofDeptIds)))
                        : []);
                $item = [
                    'id' => (int) $asgn->id,
                    'plan_id' => (int) $plan->id,
                    'year' => (int) $plan->year,
                    'department_id' => (int) $act['department_id'],
                    'department_name' => (string) ($deptNames[$act['department_id']] ?? 'Department'),
                    'kpa_title' => $act['kpa_title'],
                    'kpi_title' => $act['kpi_title'],
                    'activity' => $act['activity'],
                    'execution_mode' => $act['execution_mode'] ?? 'delivery',
                    'sla_hours' => $act['sla_hours'] ?? null,
                    'owner_id' => (int) $asgn->owner_id,
                    'assignee_id' => $effectiveAssigneeId,
                    'assignee_name' => $assigneeDisplayName,
                    'assignee_epf' => ($isGlobalViewer || $canSuperviseAny) ? (count($targetTasks) > 1 ? '' : ($assignee?->employee_number ?? '')) : '',
                    'confirmed_progress' => ($isGlobalViewer || $canSuperviseAny) ? round((float) $asgn->confirmed_progress, 2) : null,
                    'can_supervise' => $canSuperviseAny,
                    'target_tasks' => $visibleTargetTasks,
                ];
                $assignments[] = $item;
                $assignmentMap[(int) $asgn->id] = $item;
            }
        }

        // Open tasks belonging to current user (to optionally link a blocked task)
        $myTasks = DB::table('delivery_tasks as t')
            ->join('work_assignments as a', 'a.id', '=', 't.assignment_id')
            ->where('t.assignee_id', $user->id)
            ->where('t.is_active', true)
            ->whereColumn('t.generation', 'a.delivery_generation')
            ->whereNotIn('t.status', ['approved'])
            ->orderByDesc('t.id')
            ->get(['t.id', 't.title', 'a.department_id', 't.due_date']);

        $allIncidents = DB::table('service_incidents')->orderByDesc('id')->get();
        $visible = $allIncidents->filter(function ($row) use ($user, $userDeptIds, $hofDeptIds, $editorDeptIds, $allTasksById): bool {
            if (in_array($user->system_role, ['super_admin', 'md'], true)) {
                return true;
            }
            if ((int) $row->reported_by === (int) $user->id
                || (int) $row->responsible_user_id === (int) $user->id
                || (int) ($row->decided_by ?? 0) === (int) $user->id) {
                return true;
            }

            // Supervisor deductions are confidential: visible only to the penalized person,
            // the deciding supervisor, department HOF, or managers above the penalized person.
            if ($row->kind === 'deduction') {
                $targetTask = $row->target_task_id ? $allTasksById->get((int) $row->target_task_id) : null;
                if ($targetTask && (int) $targetTask->assignee_id === (int) $user->id) {
                    return true;
                }
                if (in_array((int) $row->responsible_department_id, $hofDeptIds, true)) {
                    return true;
                }
                $targetUid = (int) ($targetTask?->assignee_id ?? $row->responsible_user_id ?? 0);

                return $targetUid > 0 && $this->canSupervise((int) $user->id, $targetUid, (int) $row->responsible_department_id, $hofDeptIds);
            }

            if ($editorDeptIds !== [] && (
                in_array((int) $row->affected_department_id, $editorDeptIds, true)
                || in_array((int) $row->responsible_department_id, $editorDeptIds, true)
            )) {
                return true;
            }

            return in_array((int) $row->affected_department_id, $userDeptIds, true)
                || in_array((int) $row->responsible_department_id, $userDeptIds, true);
        })->values();

        $attachments = EvidenceAttachmentController::forItems('service_incident', $visible->pluck('id')->map(fn ($id) => (int) $id)->all());

        $incidents = $visible->map(function ($row) use ($user, $deptNames, $people, $assignmentMap, $attachments, $hofDeptIds, $managerOrHofDeptIds, $userDeptIds, $allTasksById): array {
            $asgn = $row->work_assignment_id ? ($assignmentMap[(int) $row->work_assignment_id] ?? null) : null;
            $targetTask = $row->target_task_id ? $allTasksById->get((int) $row->target_task_id) : null;
            $startedAt = $row->started_at ? strtotime((string) $row->started_at) : null;
            $endAt = $row->resolved_at ? strtotime((string) $row->resolved_at) : time();
            $downtimeHours = $startedAt && $endAt && $endAt >= $startedAt ? round(($endAt - $startedAt) / 3600, 2) : 0;
            $slaHours = $asgn['sla_hours'] ?? null;
            $slaBreached = $slaHours !== null && $downtimeHours > $slaHours;
            $inResponsibleDept = in_array((int) $row->responsible_department_id, $userDeptIds, true);
            $canDeduct = $user->system_role === 'member' && ($asgn
                ? (bool) $asgn['can_supervise']
                : $this->canSupervise(
                    (int) $user->id,
                    (int) ($row->responsible_user_id ?? 0),
                    (int) $row->responsible_department_id,
                    $hofDeptIds
                ));

            return [
                'id' => (int) $row->id,
                'kind' => $row->kind,
                'year' => (int) $row->year,
                'title' => $row->title,
                'description' => $row->description,
                'severity' => $row->severity,
                'status' => $row->status,
                'affected_department_id' => (int) $row->affected_department_id,
                'affected_department_name' => (string) ($deptNames[$row->affected_department_id] ?? 'Department'),
                'responsible_department_id' => (int) $row->responsible_department_id,
                'responsible_department_name' => (string) ($deptNames[$row->responsible_department_id] ?? 'Department'),
                'work_assignment_id' => $row->work_assignment_id ? (int) $row->work_assignment_id : null,
                'target_task_id' => $row->target_task_id ? (int) $row->target_task_id : null,
                'target_scope' => $row->target_task_id ? 'individual' : 'activity',
                'target_weight_pct' => $targetTask ? round((float) $targetTask->weight * 100, 2) : null,
                'activity_title' => $asgn['activity'] ?? null,
                'kpi_title' => $asgn['kpi_title'] ?? null,
                'execution_mode' => $asgn['execution_mode'] ?? 'delivery',
                'sla_hours' => $slaHours,
                'downtime_hours' => $downtimeHours,
                'sla_breached' => $slaBreached,
                'suggested_deduction_pct' => $this->suggestedDeduction($row->severity, $downtimeHours, $slaHours),
                'reported_by' => (int) $row->reported_by,
                'reported_by_name' => $people->get($row->reported_by)?->name ?? 'User',
                'responsible_user_id' => $row->responsible_user_id ? (int) $row->responsible_user_id : null,
                'responsible_user_name' => $row->responsible_user_id ? ($people->get($row->responsible_user_id)?->name ?? 'Owner') : null,
                'blocked_task_id' => $row->blocked_task_id ? (int) $row->blocked_task_id : null,
                'started_at' => $row->started_at,
                'resolved_at' => $row->resolved_at,
                'resolution_note' => $row->resolution_note,
                'resolved_by_name' => $row->resolved_by ? ($people->get($row->resolved_by)?->name ?? null) : null,
                'deduction_pct' => round((float) $row->deduction_pct, 2),
                'deduction_reason' => $row->deduction_reason,
                'decided_by_name' => $row->decided_by ? ($people->get($row->decided_by)?->name ?? null) : null,
                'decided_at' => $row->decided_at,
                'version' => (int) $row->version,
                'attachments' => $attachments[(int) $row->id] ?? [],
                'can_acknowledge' => $user->system_role === 'member' && $row->kind === 'incident' && $row->status === 'open' && ($inResponsibleDept || (int) $row->responsible_user_id === (int) $user->id),
                'can_resolve' => $user->system_role === 'member' && $row->kind === 'incident' && in_array($row->status, ['open', 'acknowledged'], true) && ($inResponsibleDept || (int) $row->responsible_user_id === (int) $user->id),
                'can_dispute' => $user->system_role === 'member' && $row->kind === 'incident' && in_array($row->status, ['open', 'acknowledged'], true) && (in_array((int) $row->responsible_department_id, $managerOrHofDeptIds, true) || $canDeduct),
                'can_deduct' => $canDeduct && in_array($row->status, ['open', 'acknowledged', 'resolved', 'closed'], true),
            ];
        })->values()->all();

        return response()->json([
            'departments' => $departments,
            'user_department_ids' => $userDeptIds,
            'can_report' => $user->system_role !== 'md',
            'can_direct_deduct' => collect($assignments)->contains(fn ($a) => $a['can_supervise']),
            'assignments' => $assignments,
            'my_tasks' => $myTasks,
            'incidents' => $incidents,
        ]);
    }

    public function report(Request $request): JsonResponse
    {
        $user = $request->user();
        abort_unless($user && $user->is_active && $user->system_role !== 'md', 403);
        EvidenceAttachmentController::validateRequest($request);

        $data = $request->validate([
            'affected_department_id' => ['required', 'integer', 'exists:departments,id'],
            'responsible_department_id' => ['required', 'integer', 'exists:departments,id'],
            'work_assignment_id' => ['nullable', 'integer', 'exists:work_assignments,id'],
            'blocked_task_id' => ['nullable', 'integer', 'exists:delivery_tasks,id'],
            'title' => ['required', 'string', 'max:300'],
            'description' => ['required', 'string', 'max:4000'],
            'severity' => ['required', Rule::in(['critical', 'high', 'medium', 'low'])],
            'started_at' => ['nullable', 'date'],
        ]);

        $incidentId = DB::transaction(function () use ($request, $user, $data): int {
            if ($user->system_role !== 'super_admin') {
                $allowedAffectedDepts = DB::table('department_memberships')
                    ->where('user_id', $user->id)
                    ->pluck('department_id')
                    ->map(fn ($id) => (int) $id)
                    ->merge(RequirePlanningAccess::canEdit($user) ? RequirePlanningAccess::departmentIds($user) : collect())
                    ->unique()
                    ->all();
                abort_unless(
                    in_array((int) $data['affected_department_id'], $allowedAffectedDepts, true),
                    403,
                    'You can only report service incidents on behalf of your own department.'
                );
            }
            if (! empty($data['blocked_task_id'])) {
                $blockedTask = DB::table('delivery_tasks as t')
                    ->join('work_assignments as a', 'a.id', '=', 't.assignment_id')
                    ->where('t.id', (int) $data['blocked_task_id'])
                    ->where('t.is_active', true)
                    ->first(['t.assignee_id', 'a.department_id']);
                abort_unless($blockedTask, 422, 'Selected blocked task is not active.');
                if ($user->system_role !== 'super_admin') {
                    $taskAuthorized = (int) $blockedTask->assignee_id === (int) $user->id
                        || (int) $blockedTask->department_id === (int) $data['affected_department_id'];
                    abort_unless($taskAuthorized, 403, 'You can only link a blocked task belonging to you or your affected department.');
                }
            }
            $assignment = isset($data['work_assignment_id']) ? DB::table('work_assignments')->find($data['work_assignment_id']) : null;
            if ($assignment) {
                abort_unless((int) $assignment->department_id === (int) $data['responsible_department_id'], 422, 'Selected activity must belong to the responsible department.');
            }
            $planYear = $assignment
                ? (int) DB::table('performance_plans')->where('id', $assignment->plan_id)->value('year')
                : (int) now('Asia/Colombo')->year;

            $id = DB::table('service_incidents')->insertGetId([
                'reported_by' => $user->id,
                'affected_department_id' => (int) $data['affected_department_id'],
                'responsible_department_id' => (int) $data['responsible_department_id'],
                'work_assignment_id' => $assignment ? (int) $assignment->id : null,
                'responsible_user_id' => $assignment ? (int) $assignment->assignee_id : null,
                'blocked_task_id' => isset($data['blocked_task_id']) ? (int) $data['blocked_task_id'] : null,
                'kind' => 'incident',
                'title' => $data['title'],
                'description' => $data['description'],
                'severity' => $data['severity'],
                'status' => 'open',
                'started_at' => ! empty($data['started_at']) ? date('Y-m-d H:i:s', strtotime($data['started_at'])) : now(),
                'year' => $planYear,
                'version' => 1,
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            EvidenceAttachmentController::storeFiles($request, 'service_incident', $id);
            $this->audit($request, 'incident.reported', 'Incident #'.$id.' — '.$data['title'], $data);

            // Notify responsible assignee and responsible department HOF(s)
            $notifyIds = collect();
            if ($assignment) {
                $notifyIds->push((int) $assignment->assignee_id);
                $notifyIds->push((int) $assignment->owner_id);
                $notifyIds = $notifyIds->merge($this->leafAssigneesForAssignment($assignment));
                $coIds = DB::table('assignment_co_owners')->where('work_assignment_id', $assignment->id)->pluck('user_id');
                $notifyIds = $notifyIds->merge($coIds);
            }
            $hofs = DB::table('department_memberships')
                ->where('department_id', $data['responsible_department_id'])
                ->where('responsibility', 'hof')
                ->pluck('user_id');
            foreach ($notifyIds->concat($hofs)->unique() as $recipientId) {
                if ((int) $recipientId !== (int) $user->id) {
                    NotificationController::send(
                        (int) $recipientId,
                        'incident:'.$id.':reported',
                        'incident',
                        'Service incident reported: '.$data['title'],
                        ['workspace' => 'incidents', 'page' => 'incidents', 'incident_id' => $id]
                    );
                }
            }

            return $id;
        });

        return response()->json(['id' => $incidentId, 'message' => 'Service incident reported. The responsible department has been notified.'], 201);
    }

    public function acknowledge(Request $request, int $incident): JsonResponse
    {
        $user = $request->user();
        abort_unless($user && $user->is_active && $user->system_role === 'member', 403);

        DB::transaction(function () use ($request, $user, $incident): void {
            $row = DB::table('service_incidents')->where('id', $incident)->lockForUpdate()->first();
            abort_unless($row, 404);
            abort_unless($row->status === 'open', 409, 'Only open incidents can be acknowledged.');
            $inDept = DB::table('department_memberships')->where('user_id', $user->id)->where('department_id', $row->responsible_department_id)->exists();
            abort_unless($inDept || (int) $row->responsible_user_id === (int) $user->id, 403);

            DB::table('service_incidents')->where('id', $incident)->update([
                'status' => 'acknowledged',
                'responsible_user_id' => $row->responsible_user_id ?: $user->id,
                'version' => $row->version + 1,
                'updated_at' => now(),
            ]);
            $this->audit($request, 'incident.acknowledged', 'Incident #'.$incident, ['by' => $user->id]);
        });

        return response()->json(['message' => 'Incident acknowledged.']);
    }

    public function resolve(Request $request, int $incident): JsonResponse
    {
        $user = $request->user();
        abort_unless($user && $user->is_active && $user->system_role === 'member', 403);
        EvidenceAttachmentController::validateRequest($request);

        $data = $request->validate([
            'resolution_note' => ['required', 'string', 'max:4000'],
            'resolved_at' => ['nullable', 'date'],
        ]);

        DB::transaction(function () use ($request, $user, $incident, $data): void {
            $row = DB::table('service_incidents')->where('id', $incident)->lockForUpdate()->first();
            abort_unless($row, 404);
            abort_unless(in_array($row->status, ['open', 'acknowledged'], true), 409, 'This incident is already resolved or closed.');
            $inDept = DB::table('department_memberships')->where('user_id', $user->id)->where('department_id', $row->responsible_department_id)->exists();
            abort_unless($inDept || (int) $row->responsible_user_id === (int) $user->id, 403);

            DB::table('service_incidents')->where('id', $incident)->update([
                'status' => 'resolved',
                'resolution_note' => $data['resolution_note'],
                'resolved_by' => $user->id,
                'resolved_at' => ! empty($data['resolved_at']) ? date('Y-m-d H:i:s', strtotime($data['resolved_at'])) : now(),
                'version' => $row->version + 1,
                'updated_at' => now(),
            ]);
            EvidenceAttachmentController::storeFiles($request, 'service_incident', $incident);
            $this->audit($request, 'incident.resolved', 'Incident #'.$incident, $data);

            if ((int) $row->reported_by !== (int) $user->id) {
                NotificationController::send(
                    (int) $row->reported_by,
                    'incident:'.$incident.':resolved',
                    'incident',
                    'Service incident resolved: '.$row->title,
                    ['workspace' => 'incidents', 'page' => 'incidents', 'incident_id' => $incident]
                );
            }
        });

        return response()->json(['message' => 'Incident marked as resolved. Supervisor can now record performance review / deduction.']);
    }

    public function dispute(Request $request, int $incident): JsonResponse
    {
        $user = $request->user();
        abort_unless($user && $user->is_active && $user->system_role === 'member', 403);
        $data = $request->validate([
            'reason' => ['required', 'string', 'max:2000'],
            'version' => ['sometimes', 'integer', 'min:1'],
        ]);

        DB::transaction(function () use ($request, $user, $incident, $data): void {
            $row = DB::table('service_incidents')->where('id', $incident)->lockForUpdate()->first();
            abort_unless($row, 404);
            abort_unless(
                $row->kind === 'incident' && in_array($row->status, ['open', 'acknowledged'], true),
                409,
                'Only open or acknowledged service incidents can be disputed.'
            );
            if (isset($data['version'])) {
                abort_unless((int) $row->version === (int) $data['version'], 409, 'This incident changed. Refresh and try again.');
            }
            $hofDeptIds = DB::table('department_memberships')
                ->where('user_id', $user->id)
                ->where('responsibility', 'hof')
                ->pluck('department_id')
                ->map(fn ($id) => (int) $id)
                ->all();
            $isDeptLeader = DB::table('department_memberships')
                ->where('user_id', $user->id)
                ->where('department_id', $row->responsible_department_id)
                ->whereIn('responsibility', ['hof', 'manager'])
                ->exists();
            $canSuperviseResponsible = $row->responsible_user_id
                ? $this->canSupervise((int) $user->id, (int) $row->responsible_user_id, (int) $row->responsible_department_id, $hofDeptIds)
                : false;
            abort_unless($isDeptLeader || $canSuperviseResponsible, 403, 'Only a manager or Head of Function in the responsible department can dispute an open incident.');

            DB::table('service_incidents')->where('id', $incident)->update([
                'status' => 'disputed',
                'deduction_pct' => 0,
                'deduction_reason' => 'Disputed: '.$data['reason'],
                'decided_by' => $user->id,
                'decided_at' => now(),
                'version' => $row->version + 1,
                'updated_at' => now(),
            ]);
            if ($row->work_assignment_id) {
                $this->syncOperationalAssignment((int) $row->work_assignment_id);
            }
            $this->audit($request, 'incident.disputed', 'Incident #'.$incident, $data);
        });

        return response()->json(['message' => 'Incident marked as disputed with zero score impact.']);
    }

    public function decideDeduction(Request $request, int $incident): JsonResponse
    {
        $user = $request->user();
        abort_unless($user && $user->is_active && $user->system_role === 'member', 403);

        $data = $request->validate([
            'deduction_pct' => ['required', 'numeric', 'between:0,100'],
            'deduction_reason' => ['required', 'string', 'max:2000'],
            'work_assignment_id' => ['nullable', 'integer', 'exists:work_assignments,id'],
            'target_task_id' => ['nullable', 'integer', 'exists:delivery_tasks,id'],
            'target_user_id' => ['nullable', 'integer', 'exists:users,id'],
            'version' => ['sometimes', 'integer', 'min:1'],
        ]);

        DB::transaction(function () use ($request, $user, $incident, $data): void {
            $row = DB::table('service_incidents')->where('id', $incident)->lockForUpdate()->first();
            abort_unless($row, 404);
            if (isset($data['version'])) {
                abort_unless((int) $row->version === (int) $data['version'], 409, 'This incident changed. Refresh and try again.');
            }
            $previousAssignmentId = $row->work_assignment_id ? (int) $row->work_assignment_id : null;
            $assignmentId = (int) ($data['work_assignment_id'] ?? $row->work_assignment_id ?? 0);
            $assignment = $assignmentId ? DB::table('work_assignments')->find($assignmentId) : null;
            if ($assignment) {
                abort_unless(
                    (int) $assignment->department_id === (int) $row->responsible_department_id,
                    422,
                    'Selected activity must belong to the responsible department.'
                );
            }
            $explicitTargetTaskId = array_key_exists('target_task_id', $data)
                ? ($data['target_task_id'] ? (int) $data['target_task_id'] : null)
                : ($row->target_task_id ? (int) $row->target_task_id : null);
            $targetTask = $assignment
                ? $this->resolveTargetLeafTask($assignment, $explicitTargetTaskId, isset($data['target_user_id']) ? (int) $data['target_user_id'] : null)
                : null;
            $targetUserId = (int) ($targetTask?->assignee_id ?? $assignment?->assignee_id ?? $row->responsible_user_id ?? 0);

            $hofDeptIds = DB::table('department_memberships')->where('user_id', $user->id)->where('responsibility', 'hof')->pluck('department_id')->map(fn ($id) => (int) $id)->all();
            $authorized = $targetTask && $assignment
                ? $this->canSupervise((int) $user->id, (int) $targetTask->assignee_id, (int) $row->responsible_department_id, $hofDeptIds)
                : ($assignment
                    ? $this->canSuperviseAssignment((int) $user->id, $assignment, $hofDeptIds)
                    : $this->canSupervise((int) $user->id, $targetUserId, (int) $row->responsible_department_id, $hofDeptIds));
            abort_unless($authorized, 403, 'Only the responsible person’s supervisor or department HOF can apply performance deductions.');

            DB::table('service_incidents')->where('id', $incident)->update([
                'work_assignment_id' => $assignment ? (int) $assignment->id : $row->work_assignment_id,
                'target_task_id' => $targetTask ? (int) $targetTask->id : null,
                'responsible_user_id' => $targetUserId ?: $row->responsible_user_id,
                'status' => 'closed',
                'deduction_pct' => round((float) $data['deduction_pct'], 2),
                'deduction_reason' => $data['deduction_reason'],
                'decided_by' => $user->id,
                'decided_at' => now(),
                'resolved_at' => $row->resolved_at ?: now(),
                'version' => $row->version + 1,
                'updated_at' => now(),
            ]);

            if ($previousAssignmentId && (! $assignment || $previousAssignmentId !== (int) $assignment->id)) {
                $this->syncOperationalAssignment($previousAssignmentId);
            }
            if ($assignment) {
                $this->syncOperationalAssignment((int) $assignment->id);
            }

            $this->audit($request, 'incident.deduction', 'Incident #'.$incident, [
                'deduction_pct' => $data['deduction_pct'],
                'reason' => $data['deduction_reason'],
                'target_task_id' => $targetTask ? (int) $targetTask->id : null,
            ]);
            if ($targetTask) {
                $notifyTargets = collect([(int) $targetTask->assignee_id]);
            } else {
                $notifyTargets = collect([$targetUserId])->filter();
                if ($assignment) {
                    $notifyTargets = $notifyTargets
                        ->merge($this->leafAssigneesForAssignment($assignment))
                        ->merge(DB::table('assignment_co_owners')->where('work_assignment_id', $assignment->id)->pluck('user_id')->map(fn ($id) => (int) $id));
                }
            }
            foreach ($notifyTargets->unique() as $uid) {
                if ($uid && $uid !== (int) $user->id) {
                    NotificationController::send(
                        $uid,
                        'incident:'.$incident.':deduction:'.($row->version + 1).':'.$uid,
                        'incident',
                        'Supervisor performance review recorded (-'.round((float) $data['deduction_pct'], 2).'%): '.$row->title,
                        ['workspace' => 'incidents', 'page' => 'incidents', 'incident_id' => $incident]
                    );
                }
            }
        });

        return response()->json(['message' => 'Supervisor performance deduction recorded and activity score recalculated.']);
    }

    public function directDeduction(Request $request): JsonResponse
    {
        $user = $request->user();
        abort_unless($user && $user->is_active && $user->system_role === 'member', 403);
        EvidenceAttachmentController::validateRequest($request);

        $data = $request->validate([
            'work_assignment_id' => ['required', 'integer', 'exists:work_assignments,id'],
            'target_task_id' => ['nullable', 'integer', 'exists:delivery_tasks,id'],
            'target_user_id' => ['nullable', 'integer', 'exists:users,id'],
            'title' => ['required', 'string', 'max:300'],
            'deduction_pct' => ['required', 'numeric', 'between:0.01,100'],
            'deduction_reason' => ['required', 'string', 'max:2000'],
            'severity' => ['sometimes', Rule::in(['critical', 'high', 'medium', 'low'])],
        ]);

        $id = DB::transaction(function () use ($request, $user, $data): int {
            $assignment = DB::table('work_assignments')->where('id', $data['work_assignment_id'])->lockForUpdate()->first();
            abort_unless($assignment, 404);
            $hofDeptIds = DB::table('department_memberships')->where('user_id', $user->id)->where('responsibility', 'hof')->pluck('department_id')->map(fn ($id) => (int) $id)->all();
            $targetTask = $this->resolveTargetLeafTask(
                $assignment,
                isset($data['target_task_id']) ? (int) $data['target_task_id'] : null,
                isset($data['target_user_id']) ? (int) $data['target_user_id'] : null
            );
            $authorized = $targetTask
                ? $this->canSupervise((int) $user->id, (int) $targetTask->assignee_id, (int) $assignment->department_id, $hofDeptIds)
                : $this->canSuperviseAssignment((int) $user->id, $assignment, $hofDeptIds);
            abort_unless($authorized, 403, 'Only the assignee’s supervisor or department HOF can record a performance deduction.');

            $planYear = (int) DB::table('performance_plans')->where('id', $assignment->plan_id)->value('year');
            $leafAssigneeId = $targetTask
                ? (int) $targetTask->assignee_id
                : (int) (DB::table('delivery_tasks')
                    ->where('assignment_id', $assignment->id)
                    ->where('generation', $assignment->delivery_generation)
                    ->where('is_active', true)
                    ->orderByDesc('id')
                    ->value('assignee_id') ?: $assignment->assignee_id);

            $incidentId = DB::table('service_incidents')->insertGetId([
                'reported_by' => $user->id,
                'affected_department_id' => (int) $assignment->department_id,
                'responsible_department_id' => (int) $assignment->department_id,
                'work_assignment_id' => (int) $assignment->id,
                'target_task_id' => $targetTask ? (int) $targetTask->id : null,
                'responsible_user_id' => $leafAssigneeId,
                'kind' => 'deduction',
                'title' => $data['title'],
                'description' => $data['deduction_reason'],
                'severity' => $data['severity'] ?? 'medium',
                'status' => 'closed',
                'started_at' => now(),
                'resolved_at' => now(),
                'resolved_by' => $user->id,
                'deduction_pct' => round((float) $data['deduction_pct'], 2),
                'deduction_reason' => $data['deduction_reason'],
                'decided_by' => $user->id,
                'decided_at' => now(),
                'year' => $planYear,
                'version' => 1,
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            EvidenceAttachmentController::storeFiles($request, 'service_incident', $incidentId);
            $this->syncOperationalAssignment((int) $assignment->id);
            $this->audit($request, 'supervisor.deduction', 'Assignment #'.$assignment->id.' — '.$data['title'], [
                ...$data,
                'target_task_id' => $targetTask ? (int) $targetTask->id : null,
                'responsible_user_id' => $leafAssigneeId,
            ]);

            if ($targetTask) {
                $notifyTargets = collect([(int) $targetTask->assignee_id]);
            } else {
                $notifyTargets = collect([(int) $assignment->assignee_id, $leafAssigneeId])
                    ->merge($this->leafAssigneesForAssignment($assignment))
                    ->merge(DB::table('assignment_co_owners')->where('work_assignment_id', $assignment->id)->pluck('user_id')->map(fn ($id) => (int) $id))
                    ->unique();
            }
            foreach ($notifyTargets as $uid) {
                if ($uid !== (int) $user->id) {
                    NotificationController::send(
                        $uid,
                        'deduction:'.$incidentId.':'.$uid,
                        'incident',
                        'Supervisor performance deduction (-'.round((float) $data['deduction_pct'], 2).'%): '.$data['title'],
                        ['workspace' => 'incidents', 'page' => 'incidents', 'incident_id' => $incidentId]
                    );
                }
            }

            return $incidentId;
        });

        return response()->json(['id' => $id, 'message' => 'Supervisor performance deduction recorded and score updated.'], 201);
    }

    public function syncOperationalAssignment(int $assignmentId): void
    {
        $assignment = DB::table('work_assignments')->where('id', $assignmentId)->lockForUpdate()->first();
        if (! $assignment) {
            return;
        }
        $plan = DB::table('performance_plans')->find($assignment->plan_id);
        $act = $plan ? collect(app(HofWorkController::class)->activities($plan))->firstWhere('activity_code', $assignment->activity_code) : null;
        $isOperational = ($act['execution_mode'] ?? 'delivery') === 'operational';

        $closedRows = DB::table('service_incidents')
            ->where('work_assignment_id', $assignmentId)
            ->where('status', 'closed')
            ->get(['target_task_id', 'deduction_pct']);
        $activityWideDeduction = (float) $closedRows->whereNull('target_task_id')->sum('deduction_pct');
        $deductionsByTask = $closedRows->whereNotNull('target_task_id')
            ->groupBy('target_task_id')
            ->map(fn ($group) => (float) $group->sum('deduction_pct'));

        $activeTasks = DB::table('delivery_tasks')
            ->where('assignment_id', $assignmentId)
            ->where('generation', $assignment->delivery_generation)
            ->where('is_active', true)
            ->get();

        if ($activeTasks->isEmpty()) {
            if ($isOperational) {
                $score = max(0.0, round(100.0 - $activityWideDeduction, 2));
                DB::table('work_assignments')->where('id', $assignmentId)->update([
                    'reported_progress' => $score,
                    'confirmed_progress' => $score,
                    'version' => $assignment->version + 1,
                    'updated_at' => now(),
                ]);
            } else {
                app(DeliveryController::class)->rollup($assignment);
            }

            return;
        }

        $parentIds = $activeTasks->pluck('parent_task_id')->filter()->map(fn ($id) => (int) $id)->flip();
        foreach ($activeTasks as $task) {
            if ($parentIds->has((int) $task->id)) {
                continue;
            }
            $taskDeduct = $activityWideDeduction + (float) ($deductionsByTask->get((int) $task->id) ?? 0.0);
            if ($isOperational) {
                $score = max(0.0, round(100.0 - $taskDeduct, 2));
                DB::table('delivery_tasks')->where('id', $task->id)->update([
                    'reported_progress' => $score,
                    'confirmed_progress' => $score,
                    'status' => $score >= 100 ? 'approved' : 'in_progress',
                    'updated_at' => now(),
                ]);
            } else {
                if ($task->status !== 'approved') {
                    continue;
                }
                $latestApproved = DB::table('task_submissions')
                    ->where('task_id', $task->id)
                    ->where('decision', 'approved')
                    ->orderByDesc('id')
                    ->first(['approved_score']);
                $baseApproved = $latestApproved && $latestApproved->approved_score !== null
                    ? (float) $latestApproved->approved_score
                    : 100.0;
                $adjusted = max(0.0, round($baseApproved - $taskDeduct, 2));
                DB::table('delivery_tasks')->where('id', $task->id)->update([
                    'confirmed_progress' => $adjusted,
                    'updated_at' => now(),
                ]);
            }
        }

        app(DeliveryController::class)->rollup($assignment);
    }

    private function resolveTargetLeafTask(object $assignment, ?int $targetTaskId, ?int $targetUserId): ?object
    {
        if ($targetTaskId === null && $targetUserId === null) {
            return null;
        }
        $activeTasks = DB::table('delivery_tasks')
            ->where('assignment_id', $assignment->id)
            ->where('generation', $assignment->delivery_generation)
            ->where('is_active', true)
            ->get();
        $parentIds = $activeTasks->pluck('parent_task_id')->filter()->map(fn ($id) => (int) $id)->flip();
        $leafTasks = $activeTasks->filter(fn ($t) => ! $parentIds->has((int) $t->id));

        if ($targetTaskId !== null) {
            $task = $leafTasks->firstWhere('id', $targetTaskId);
            abort_unless($task, 422, 'Choose an active individual task belonging to this activity.');

            return $task;
        }

        $byUser = $leafTasks->firstWhere('assignee_id', $targetUserId);
        abort_unless($byUser, 422, 'The selected employee does not have an active individual task on this activity.');

        return $byUser;
    }

    private function leafAssigneesForAssignment(object $assignment): array
    {
        $activeTasks = DB::table('delivery_tasks')
            ->where('assignment_id', $assignment->id)
            ->where('generation', $assignment->delivery_generation)
            ->where('is_active', true)
            ->get(['id', 'parent_task_id', 'assignee_id']);
        $parentIds = $activeTasks->pluck('parent_task_id')->filter()->map(fn ($id) => (int) $id)->flip();

        return $activeTasks->filter(fn ($t) => ! $parentIds->has((int) $t->id))
            ->pluck('assignee_id')
            ->map(fn ($id) => (int) $id)
            ->unique()
            ->values()
            ->all();
    }

    private function canSuperviseAssignment(int $actorId, object $assignment, array $hofDeptIds): bool
    {
        if ($this->canSupervise($actorId, (int) $assignment->assignee_id, (int) $assignment->department_id, $hofDeptIds)) {
            return true;
        }
        $taskAssignees = (WorkReadCache::activeTasksByAssignment()->get($assignment->id) ?? collect())
            ->filter(fn ($t) => (int) $t->generation === (int) $assignment->delivery_generation)
            ->pluck('assignee_id')
            ->map(fn ($id) => (int) $id)
            ->unique();
        foreach ($taskAssignees as $uid) {
            if ($this->canSupervise($actorId, $uid, (int) $assignment->department_id, $hofDeptIds)) {
                return true;
            }
        }
        $coOwnersByAsgn = WorkReadCache::remember('shared:assignment-co-owners:by-asgn', fn () => WorkReadCache::assignmentCoOwners()->groupBy('work_assignment_id'));
        $coOwners = ($coOwnersByAsgn->get($assignment->id) ?? collect())
            ->pluck('user_id')
            ->map(fn ($id) => (int) $id)
            ->unique();
        foreach ($coOwners as $uid) {
            if ($this->canSupervise($actorId, $uid, (int) $assignment->department_id, $hofDeptIds)) {
                return true;
            }
        }

        return false;
    }

    private function canSupervise(int $actorId, int $targetUserId, int $departmentId, array $hofDeptIds): bool
    {
        if ($targetUserId === $actorId) {
            return false;
        }
        if (in_array($departmentId, $hofDeptIds, true)) {
            return true;
        }
        if ($targetUserId <= 0) {
            return false;
        }
        $byDeptUser = WorkReadCache::remember('shared:reporting-by-dept-user', function (): array {
            $map = [];
            foreach (WorkReadCache::reportingEdges() as $edge) {
                $map[(int) $edge->department_id][(int) $edge->user_id][] = (int) $edge->manager_id;
            }

            return $map;
        });
        $deptEdges = $byDeptUser[$departmentId] ?? [];
        $queue = [$targetUserId];
        $visited = [$targetUserId => true];
        while ($queue !== []) {
            $current = array_shift($queue);
            foreach ($deptEdges[$current] ?? [] as $managerId) {
                if ($managerId === $actorId) {
                    return true;
                }
                if (! isset($visited[$managerId])) {
                    $visited[$managerId] = true;
                    $queue[] = $managerId;
                }
            }
        }

        return false;
    }

    private function suggestedDeduction(string $severity, float $downtimeHours, ?int $slaHours): float
    {
        if ($slaHours !== null && $downtimeHours <= $slaHours) {
            return 0.0;
        }
        $excess = $slaHours !== null ? max(0, $downtimeHours - $slaHours) : $downtimeHours;
        if ($severity === 'critical') {
            return $excess > 6 ? 15.0 : ($excess > 2 ? 10.0 : 5.0);
        }
        if ($severity === 'high') {
            return $excess > 8 ? 10.0 : 5.0;
        }

        return $excess > 24 ? 5.0 : 2.0;
    }

    private function audit(Request $request, string $action, string $subject, array $after): void
    {
        DB::table('admin_activity')->insert([
            'actor_id' => $request->user()->id,
            'action' => $action,
            'subject' => $subject,
            'after_data' => json_encode($after),
            'created_at' => now(),
        ]);
    }
}
