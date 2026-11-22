<?php

namespace App\Http\Controllers;

use App\Http\Middleware\RequirePlanningAccess;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class OngoingWorkController extends Controller
{
    public function showTask(Request $request, int $task): JsonResponse
    {
        return $this->show($request, null, $task);
    }

    public function saveTask(Request $request, int $task): JsonResponse
    {
        return $this->save($request, null, $task);
    }

    private function context(Request $request, int $assignment, ?int $task, bool $lock = false): array
    {
        $delivery = app(DeliveryController::class);
        if ($lock) {
            [$parent] = $delivery->lockAssignment($assignment);
        } else {
            $parent = DB::table('work_assignments')->find($assignment);
            abort_unless($parent, 404);
        }
        $branch = $task ? DB::table('delivery_tasks')->where('id', $task)->when($lock, fn ($q) => $q->lockForUpdate())->first() : null;
        abort_unless(! $task || ($branch && $branch->is_active && (int) $branch->assignment_id === $assignment && (int) $branch->generation === (int) $parent->delivery_generation), 409, 'This work branch is no longer current.');
        $responsible = (int) ($branch?->assignee_id ?? $parent->assignee_id);
        $canManage = ($responsible === $request->user()->id && $delivery->canDivide($responsible, (int) $parent->department_id))
            || RequirePlanningAccess::canManageWork($request->user(), (int) $parent->plan_id, (int) $parent->department_id);
        abort_unless($canManage || (! $lock && $branch && $responsible === $request->user()->id), 403);
        abort_unless($delivery->context($parent)['valid'] && (! $branch || $delivery->taskEligible($branch, $parent)), 409, 'The source activity or reporting relationship changed.');
        $children = DB::table('delivery_tasks')->where('assignment_id', $assignment)->where('generation', $parent->delivery_generation)
            ->where('is_active', true)->where('parent_task_id', $task)->orderBy('id')->get();
        $blocked = null;
        if ($branch && ((float) $branch->reported_progress > 0 || DB::table('task_submissions')->where('task_id', $branch->id)->exists()) && $children->isEmpty()) {
            $blocked = 'A task already performed directly cannot be converted into a parent activity.';
        }
        if (DB::table('kpi_handoff_activities')->whereIn('task_id', $children->pluck('id'))->exists()) {
            $blocked = 'This work was handed to another KPI owner. Manage work in the receiving manager branch.';
        }
        // Replacements are priced against the existing task tree and cannot be silently diluted.
        if (DB::table('work_replacements as r')->join('delivery_tasks as t', 't.id', '=', 'r.task_id')->where('t.assignment_id', $assignment)->where('t.generation', $parent->delivery_generation)->exists()) {
            $blocked = 'Approved replacement work protects this allocation. Review the replacement before changing its work scope.';
        }
        if ($children->contains(fn ($child) => $child->work_kind === 'activity')) {
            $blocked = 'A complete activity has been assigned onward. Open that receiving manager activity to add work.';
        }

        return [$parent, $branch, $responsible, $children, $blocked];
    }

    private function assignmentFor(?int $assignment, ?int $task): int
    {
        if ($assignment !== null) {
            return $assignment;
        }
        $row = DB::table('delivery_tasks')->find($task);
        abort_unless($row, 404);

        return (int) $row->assignment_id;
    }

    private function points(object $task): float
    {
        return (float) ($task->work_points ?? round((float) $task->weight * 100, 4));
    }

    public function show(Request $request, ?int $assignment = null, ?int $task = null): JsonResponse
    {
        [$parent, $branch, $responsible, $children, $blocked] = $this->context($request, $this->assignmentFor($assignment, $task), $task);
        $started = DB::table('task_submissions')->whereIn('task_id', $children->pluck('id'))->pluck('task_id');
        $divided = DB::table('delivery_tasks')->whereIn('parent_task_id', $children->pluck('id'))->where('is_active', true)->pluck('parent_task_id');
        $periods = DB::table('delivery_work_periods')->where('assignment_id', $parent->id)->where('generation', $parent->delivery_generation)
            ->where('branch_key', $task ?? 0)->orderByDesc('period')->get()->map(fn ($row) => [...(array) $row, 'snapshot' => json_decode($row->snapshot, true)]);

        return response()->json([
            'version' => (int) ($branch?->version ?? $parent->version), 'blocked_reason' => $blocked,
            'can_manage' => ($responsible === $request->user()->id && app(DeliveryController::class)->canDivide($responsible, (int) $parent->department_id))
                || RequirePlanningAccess::canManageWork($request->user(), (int) $parent->plan_id, (int) $parent->department_id),
            'responsible_id' => $responsible, 'period' => now('Asia/Colombo')->format('Y-m'), 'periods' => $periods,
            'confirmed_progress' => (float) ($branch?->confirmed_progress ?? $parent->confirmed_progress),
            'tasks' => $children->map(fn ($row) => [...(array) $row, 'points' => $this->points($row),
                'protected' => (float) $row->reported_progress > 0 || $started->contains($row->id) || $divided->contains($row->id)]),
        ]);
    }

    public function save(Request $request, ?int $assignment = null, ?int $task = null): JsonResponse
    {
        $assignment = $this->assignmentFor($assignment, $task);
        $data = $request->validate([
            'version' => ['required', 'integer', 'min:1'], 'reason' => ['required', 'string', 'max:1000'],
            'action' => ['required', Rule::in(['add', 'edit', 'cancel', 'close_period'])],
            'task_id' => ['required_if:action,edit,cancel', 'nullable', 'integer'],
            'title' => ['required_if:action,add,edit', 'string', 'max:500'],
            'assignee_id' => ['required_if:action,add,edit', 'integer'],
            'points' => ['required_if:action,add,edit', 'numeric', 'between:0.01,10000'],
            'due_date' => ['required_if:action,add,edit', 'date_format:Y-m-d'],
            'instructions' => ['nullable', 'string', 'max:2000'],
            'period' => ['required_if:action,close_period', 'date_format:Y-m'],
        ]);
        DB::transaction(function () use ($request, $data, $assignment, $task): void {
            [$parent, $branch, $responsible, $children, $blocked] = $this->context($request, $assignment, $task, true);
            abort_if($blocked, 409, $blocked ?? 'This work scope is protected.');
            abort_unless((int) ($branch?->version ?? $parent->version) === (int) $data['version'], 409, 'This work changed. Refresh before saving.');
            $before = $children->map(fn ($row) => (array) $row)->all();
            if ($data['action'] === 'close_period') {
                abort_unless($data['period'] === now('Asia/Colombo')->format('Y-m'), 422, 'Close the current month only. Past snapshots cannot be backdated.');
                abort_if($children->isEmpty(), 422, 'Add work before closing a period.');
                abort_if(DB::table('delivery_work_periods')->where('assignment_id', $assignment)->where('generation', $parent->delivery_generation)->where('branch_key', $task ?? 0)->where('period', $data['period'])->exists(), 409, 'This period already has an immutable review snapshot.');
                $snapshot = ['tasks' => $before, 'confirmed_progress' => (float) ($branch?->confirmed_progress ?? $parent->confirmed_progress),
                    'approved_count' => $children->where('status', 'approved')->count(), 'total_count' => $children->count(), 'basis' => 'Cumulative work at review closure'];
                DB::table('delivery_work_periods')->insert(['assignment_id' => $assignment, 'generation' => $parent->delivery_generation, 'branch_key' => $task ?? 0,
                    'period' => $data['period'], 'closed_by' => $request->user()->id, 'snapshot' => json_encode($snapshot), 'closed_at' => now()]);
                $this->audit($request, 'work.period_closed', $parent, $task, [], $snapshot, $data['reason']);

                return;
            }
            $target = isset($data['task_id']) ? $children->firstWhere('id', $data['task_id']) : null;
            if ($data['action'] !== 'add') {
                abort_unless($target, 422, 'Choose a current item within this work branch.');
                abort_if((float) $target->reported_progress > 0 || DB::table('task_submissions')->where('task_id', $target->id)->exists()
                    || DB::table('delivery_tasks')->where('parent_task_id', $target->id)->where('is_active', true)->exists(), 409, 'Started, submitted, approved or divided items keep their existing details. Add another work item instead.');
            }
            if ($data['action'] === 'cancel') {
                abort_unless($children->count() > 1, 422, 'Keep at least one work item in an active allocation.');
                DB::table('delivery_tasks')->where('id', $target->id)->update(['is_active' => false, 'version' => $target->version + 1, 'updated_at' => now()]);
            } else {
                abort_if($data['action'] === 'add' && $children->count() >= 500, 422, 'An activity can have up to 500 active work items.');
                $assignee = (int) $data['assignee_id'];
                $eligible = DB::table('department_memberships as m')->join('users as u', 'u.id', '=', 'm.user_id')->where('m.department_id', $parent->department_id)
                    ->where('m.user_id', $assignee)->whereIn('m.responsibility', ['hof', 'manager', 'employee'])->where('u.is_active', true)->where('u.system_role', 'member')->exists();
                abort_unless($eligible && ($assignee === $responsible || DB::table('reporting_relationships')->where('department_id', $parent->department_id)->where('manager_id', $responsible)->where('user_id', $assignee)->exists()), 422, 'Choose yourself or an active direct report in this department.');
                $ancestor = $branch;
                while ($ancestor) {
                    abort_if($assignee !== $responsible && (int) $ancestor->assignee_id === $assignee, 422, 'Work cannot be delegated back to an earlier owner.');
                    $ancestor = $ancestor->parent_task_id ? DB::table('delivery_tasks')->find($ancestor->parent_task_id) : null;
                }
                $due = $branch ? app(TimelinessController::class)->effectiveDue($branch, $parent) : $parent->due_date;
                abort_if($due && $data['due_date'] > substr((string) $due, 0, 10), 422, 'The work item deadline must be on or before the parent deadline.');
                $reviewer = $assignee === $responsible ? ($branch?->reviewer_id ?? $parent->owner_id) : $responsible;
                // A non-HOF personal plan retains the reporting reviewer established at activation.
                if ($assignee === $responsible && ! $branch && (int) $parent->owner_id === $responsible && ! DB::table('department_memberships')->where('user_id', $responsible)->where('department_id', $parent->department_id)->where('responsibility', 'hof')->exists()) {
                    $reviewer = $children->first()?->reviewer_id ?? $parent->owner_id;
                }
                $attributes = ['title' => $data['title'], 'instructions' => $data['instructions'] ?? null, 'assignee_id' => $assignee, 'reviewer_id' => $reviewer,
                    'work_points' => round((float) $data['points'], 4), 'due_date' => $data['due_date'], 'updated_at' => now()];
                if ($target) {
                    DB::table('delivery_tasks')->where('id', $target->id)->update([...$attributes, 'version' => $target->version + 1]);
                    $id = $target->id;
                } else {
                    $id = DB::table('delivery_tasks')->insertGetId([...$attributes, 'assignment_id' => $assignment, 'generation' => $parent->delivery_generation,
                        'parent_task_id' => $task, 'manager_id' => $responsible, 'work_kind' => 'task', 'weight' => 1, 'created_at' => now()]);
                }
                if ($assignee !== $request->user()->id) {
                    NotificationController::send($assignee, 'ongoing-work:'.$id.':'.($target?->version ?? 0), 'assignment', 'Work assigned or updated: '.$data['title'], ['workspace' => 'delivery', 'page' => 'tasks', 'task_id' => $id]);
                }
            }
            $updated = DB::table('delivery_tasks')->where('assignment_id', $assignment)->where('generation', $parent->delivery_generation)
                ->where('is_active', true)->where('parent_task_id', $task)->orderBy('id')->get();
            $this->normalize($updated);
            app(DeliveryController::class)->rollup($parent);
            $after = DB::table('delivery_tasks')->whereIn('id', $updated->pluck('id'))->get()->map(fn ($row) => (array) $row)->all();
            $this->audit($request, 'work.item_'.$data['action'], $parent, $task, $before, $after, $data['reason']);
        });

        return response()->json(['message' => $data['action'] === 'close_period' ? 'Review snapshot saved. Future work will not change it.' : 'Work saved. Weights and live completion recalculated.']);
    }

    private function normalize(Collection $items): void
    {
        $total = $items->sum(fn ($row) => $this->points($row));
        abort_unless($total > 0, 422, 'Work points must be greater than zero.');
        $units = [];
        $remainders = [];
        foreach ($items as $row) {
            $exact = $this->points($row) / $total * 10000;
            $units[$row->id] = (int) floor($exact);
            $remainders[$row->id] = $exact - floor($exact);
        }
        arsort($remainders, SORT_NUMERIC);
        $remaining = 10000 - array_sum($units);
        foreach (array_keys($remainders) as $id) {
            if ($remaining-- <= 0) {
                break;
            }
            $units[$id]++;
        }
        foreach ($items as $row) {
            abort_unless($units[$row->id] > 0, 422, 'The points difference is too large. Every work item must retain at least 0.01% weight.');
            DB::table('delivery_tasks')->where('id', $row->id)->update(['work_points' => $this->points($row), 'weight' => $units[$row->id] / 10000, 'version' => $row->version + 1, 'updated_at' => now()]);
        }
    }

    private function audit(Request $request, string $action, object $parent, ?int $task, array $before, array $after, string $reason): void
    {
        DB::table('admin_activity')->insert(['actor_id' => $request->user()->id, 'action' => $action, 'subject' => 'Activity '.$parent->activity_code,
            'before_data' => json_encode($before), 'after_data' => json_encode(['branch_task_id' => $task, 'generation' => $parent->delivery_generation, 'reason' => $reason, 'data' => $after]), 'created_at' => now()]);
    }
}
