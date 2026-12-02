<?php

namespace App\Http\Controllers;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

class MdDashboardController extends Controller
{
    public function workspace(Request $request): JsonResponse
    {
        abort_unless($request->user()?->is_active && $request->user()->system_role === 'md', 403, 'An active MD account is required.');
        $data = $request->validate(['year' => ['nullable', 'integer', 'between:2000,2100']]);
        $year = (int) ($data['year'] ?? now()->year);
        $rows = $this->activities($year);

        return response()->json([
            'year' => $year, 'as_of' => now()->toIso8601String(), 'activities' => $rows,
            'years' => DB::table('performance_plans')->whereNotNull('published_revision')->distinct()->orderByDesc('year')->pluck('year'),
            'departments' => DB::table('departments')->where('is_active', true)->orderBy('name')->get(['id', 'name', 'code']),
            'hofs' => DB::table('department_memberships as m')->join('users as u', 'u.id', '=', 'm.user_id')->join('departments as d', 'd.id', '=', 'm.department_id')->where('m.responsibility', 'hof')->where('u.is_active', true)->where('u.system_role', 'member')->where('d.is_active', true)->select('u.id', 'u.name', 'u.designation', 'u.avatar_path', 'm.department_id')->orderBy('u.name')->get()->map(function ($row) {
                $row->avatar_url = ProfilePhotoController::url((int) $row->id, $row->avatar_path);
                unset($row->avatar_path);

                return $row;
            }),
        ]);
    }

    public function activities(int $year, ?int $owner = null): array
    {
        $people = DB::table('users')->get(['id', 'name', 'designation'])->keyBy('id');
        $rows = [];
        $tasksByAsgn = WorkReadCache::activeTasksByAssignment();
        $alignmentCtrl = app(KpiAlignmentController::class);
        $alignmentsByParent = WorkReadCache::kpiAlignmentsByParent();
        foreach (DB::table('performance_plans')->where('year', $year)->when($owner, fn ($query) => $query->where('owner_id', $owner))->whereNotNull('published_revision')->get() as $plan) {
            foreach (app(KpiAssignmentController::class)->rowsForPlan($plan) as $row) {
                $assignment = $row['assignment'];
                $valid = $assignment && app(DeliveryController::class)->context($assignment)['valid'];
                $tasks = $assignment
                    ? ($tasksByAsgn->get($assignment->id) ?? collect())->filter(fn ($t) => (int) $t->generation === (int) $assignment->delivery_generation)->values()
                    : collect();
                $ready = $tasks->isNotEmpty() && abs($tasks->whereNull('parent_task_id')->sum('weight') - 1) < 0.00005
                    && ! $tasks->contains(fn ($task) => ! app(DeliveryController::class)->taskEligible($task, $assignment));
                $ownApproved = $valid && $ready ? (float) $assignment->confirmed_progress : 0.0;
                $ownReported = $assignment ? (float) $assignment->reported_progress : 0.0;
                $alignLinks = $alignmentsByParent->get(((int) $plan->id).':'.$row['kpi_code']) ?? collect();
                $alignedCount = $alignLinks->count();
                if ($alignedCount > 0) {
                    $parentOwnW = (float) ($alignLinks->first()->parent_own_weight ?? 0);
                    $kpiEffApproved = $alignmentCtrl->effectiveKpiProgress((int) $plan->id, (string) $row['kpi_code'], 'confirmed_progress');
                    $kpiEffReported = $alignmentCtrl->effectiveKpiProgress((int) $plan->id, (string) $row['kpi_code'], 'reported_progress');
                    $kpiOwnApproved = $alignmentCtrl->ownKpiProgress((int) $plan->id, (string) $row['kpi_code'], 'confirmed_progress');
                    $kpiOwnReported = $alignmentCtrl->ownKpiProgress((int) $plan->id, (string) $row['kpi_code'], 'reported_progress');
                    $childrenApprovedPart = max(0.0, $kpiEffApproved - ($parentOwnW * $kpiOwnApproved));
                    $childrenReportedPart = max(0.0, $kpiEffReported - ($parentOwnW * $kpiOwnReported));
                    $approved = round(min(100.0, ($parentOwnW * $ownApproved) + $childrenApprovedPart), 4);
                    $reported = round(min(100.0, ($parentOwnW * $ownReported) + $childrenReportedPart), 4);
                } else {
                    $approved = $ownApproved;
                    $reported = $ownReported;
                }
                $due = $assignment?->due_date ? substr((string) $assignment->due_date, 0, 10) : $row['due_date'];
                $pending = $valid && $ready ? $tasks->where('status', 'submitted')->count() : 0;
                $rows[] = [
                    'key' => $plan->id.':'.$row['activity_code'], 'plan_id' => (int) $plan->id, 'plan_code' => $plan->code,
                    'kpi_code' => $row['kpi_code'], 'aligned_children_count' => $alignedCount,
                    'owner_id' => (int) $plan->owner_id, 'owner_name' => $people[$plan->owner_id]->name ?? 'Previous HOF',
                    'department_id' => $row['department_id'], 'kpa' => $row['kpa_title'], 'kpi' => $row['kpi_title'],
                    'source_document' => $row['source_document'] ?? null,
                    'activity' => $row['activity'], 'code' => $row['activity_code'], 'weight' => $row['personal_weight'],
                    'assignee' => $assignment ? ($people[$assignment->assignee_id]->name ?? 'Previous owner') : null,
                    'timeliness' => $valid && $ready ? ($row['timeliness'] ?? null) : null,
                    'approved' => $approved, 'reported' => $reported,
                    'due_date' => $due, 'overdue' => $ready && $valid ? $tasks->filter(fn ($task) => ! $tasks->contains('parent_task_id', $task->id))->contains(fn ($task) => app(WorkChangeController::class)->overdue($task, $assignment)) : ($approved < 100 && $due && $due < now()->toDateString()),
                    'pending' => $pending, 'needs_review' => (bool) ($assignment && (! $valid || ($tasks->isNotEmpty() && ! $ready))),
                    'tasks' => $tasks->map(fn ($task) => [
                        'timeliness' => $valid && $ready ? (app(TimelinessController::class)->forAssignment($assignment)['tasks'][$task->id] ?? null) : null,
                        'id' => $task->id, 'parent_task_id' => $task->parent_task_id, 'title' => $task->title,
                        'owner' => $people[$task->assignee_id]->name ?? 'Previous owner',
                        'reviewer' => app(DeliveryController::class)->selfConfirmable($task, $assignment) ? 'HOF confirmation' : ($people[$task->reviewer_id]->name ?? 'Previous reviewer'),
                        'weight' => (float) $task->weight, 'activity_weight' => $this->activityWeight($task, $tasks->keyBy('id')), 'confirmed_progress' => app(WorkChangeController::class)->effectiveProgress($task),
                        'replacement' => app(WorkChangeController::class)->replacement((int) $task->id), 'status' => app(WorkChangeController::class)->displayStatus($task), 'due_date' => $task->due_date ? substr((string) $task->due_date, 0, 10) : null,
                    ])->all(),
                ];
            }
        }

        return $rows;
    }

    private function activityWeight(object $task, Collection $tasks): float
    {
        $weight = (float) $task->weight;
        while ($task->parent_task_id !== null) {
            $parent = $tasks->get($task->parent_task_id);
            if (! $parent || (int) $parent->id >= (int) $task->id) {
                return 0;
            }
            $weight *= (float) $parent->weight;
            $task = $parent;
        }

        return round($weight, 8);
    }
}
