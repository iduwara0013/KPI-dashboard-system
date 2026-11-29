<?php

namespace App\Http\Controllers;

use App\Http\Middleware\RequirePlanningAccess;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

class KpiAssignmentController extends Controller
{
    public function summaries(array $rows, Collection $delegations): array
    {
        $result = [];
        $coOwnersByDel = $delegations->isEmpty() ? collect() : WorkReadCache::remember('kpi-del-co-owners:all', fn () => DB::table('kpi_delegation_co_owners')
            ->orderBy('id')
            ->get()
            ->groupBy('kpi_delegation_id'));
        foreach (collect($rows)->groupBy(fn ($row) => $row['plan_id'].':'.$row['kpi_code']) as $group) {
            $first = $group->first();
            $delegation = $delegations->first(fn ($record) => (int) $record->plan_id === $first['plan_id'] && $record->kpi_code === $first['kpi_code']);
            if ($delegation) {
                $ids = ($coOwnersByDel->get($delegation->id) ?? collect())->pluck('user_id')->map(fn ($id) => (int) $id)->all();
                $delegation->co_owner_ids = array_values(array_unique([(int) $delegation->assignee_id, ...$ids]));
            }
            $signature = hash('sha256', json_encode($group->map(fn ($row) => [$row['activity_code'], $row['source_signature']])->values()->all()));
            $eligible = ! $delegation || app(HofWorkController::class)->recipientRole((int) $delegation->owner_id, (int) $delegation->assignee_id, (int) $first['department_id']) === $delegation->recipient_role;
            $activeHof = ! $delegation || WorkReadCache::hasActiveRole((int) $delegation->owner_id, (int) $first['department_id'], 'hof');
            $ownConfirmed = $group->sum(fn ($row) => $row['activity_weight'] * (($row['source_changed'] ?? false) || ! ($row['assignee_eligible'] ?? true) ? 0 : (float) ($row['assignment']->confirmed_progress ?? 0)));
            $alignmentCtrl = app(KpiAlignmentController::class);
            $hasAlignments = $alignmentCtrl->hasAlignments((int) $first['plan_id'], (string) $first['kpi_code']);
            $alignedLinks = $hasAlignments ? (WorkReadCache::kpiAlignmentsByParent()->get(((int) $first['plan_id']).':'.$first['kpi_code']) ?? collect()) : collect();
            $confirmed = $hasAlignments
                ? $alignmentCtrl->effectiveKpiProgress((int) $first['plan_id'], (string) $first['kpi_code'])
                : $ownConfirmed;
            $result[] = [...$first, 'activity' => $first['kpi_title'], 'activities' => $group->values()->all(),
                'personal_weight' => round($first['kpa_weight'] * $first['kpi_weight'], 8),
                'source_signature' => $signature, 'delegation' => $delegation,
                'valid' => $delegation && $activeHof && $eligible && $delegation->source_signature === $signature,
                'confirmed_progress' => round($confirmed, 4),
                'own_confirmed_progress' => round($ownConfirmed, 4),
                'aligned_children_count' => $alignedLinks->count(),
                'parent_own_weight' => $alignedLinks->isNotEmpty() ? round((float) $alignedLinks->first()->parent_own_weight, 4) : 0.0,
                'timeliness' => app(TimelinessController::class)->combine($group->map(fn ($row) => ['weight' => $row['activity_weight'], 'timeliness' => ($row['source_changed'] ?? false) || ! ($row['assignee_eligible'] ?? true) ? null : ($row['timeliness'] ?? null)])->all()),
            ];
        }

        return $result;
    }

    public function rowsForPlan(object $plan, ?array $codes = null): array
    {
        $all = WorkReadCache::remember('plan-rows:'.$plan->id.':'.$plan->published_revision, fn () => $this->planRows($plan));
        if ($codes === null) {
            return $all;
        }

        return array_values(array_filter($all, fn (array $row): bool => in_array($row['kpi_code'], $codes, true)));
    }

    private function planRows(object $plan): array
    {
        $allAssignments = WorkReadCache::remember('alloc:work-assignments-by-id', fn () => DB::table('work_assignments')->get()->keyBy('id'));
        $assignments = $allAssignments->filter(fn ($a) => (int) $a->plan_id === (int) $plan->id)->keyBy('activity_code');
        $coOwnersByAsgn = WorkReadCache::remember('shared:assignment-co-owners:scope-assignment', fn () => WorkReadCache::assignmentCoOwners()
            ->where('scope', 'assignment')
            ->groupBy('work_assignment_id'));
        $tasksByAsgn = WorkReadCache::activeTasksByAssignment();
        $subsByTask = WorkReadCache::submissionsByTask();

        return array_map(function (array $row) use ($plan, $assignments, $coOwnersByAsgn, $tasksByAsgn, $subsByTask): array {
            $rawAssignment = $assignments->get($row['activity_code']);
            $assignment = $rawAssignment ? clone $rawAssignment : null;
            $valid = $assignment && app(DeliveryController::class)->context($assignment, $plan)['valid'];
            if ($assignment) {
                $ids = ($coOwnersByAsgn->get($assignment->id) ?? collect())->pluck('user_id')->map(fn ($id) => (int) $id)->all();
                $assignment->co_owner_ids = array_values(array_unique([(int) $assignment->assignee_id, ...$ids]));
                if (! $valid) {
                    $assignment->confirmed_progress = 0;
                }
            }
            $eligible = ! $assignment || app(HofWorkController::class)->recipientRole((int) $plan->owner_id, (int) $assignment->assignee_id, $row['department_id']) === $assignment->recipient_role;
            $timeliness = null;
            if ($valid) {
                $asgnTasks = ($tasksByAsgn->get($assignment->id) ?? collect())->where('generation', $assignment->delivery_generation)->values();
                $asgnSubs = $asgnTasks->flatMap(fn ($t) => $subsByTask->get($t->id) ?? collect())->values();
                $timeliness = app(TimelinessController::class)->forAssignment($assignment, $asgnTasks, $asgnSubs)['summary'];
            }

            return [...$row, 'timeliness' => $timeliness, 'assignment' => $assignment, 'source_changed' => $assignment && $assignment->source_signature !== $row['source_signature'], 'assignee_eligible' => $eligible];
        }, app(HofWorkController::class)->activities($plan));
    }

    public function forRecipient(int $user): array
    {
        return WorkReadCache::remember('recipient:'.$user, fn () => $this->recipientRows($user));
    }

    private function recipientRows(int $user): array
    {
        $allCoDelsByUser = WorkReadCache::remember('kpi-del-co-owners:by-user', fn () => DB::table('kpi_delegation_co_owners')
            ->get(['user_id', 'kpi_delegation_id'])
            ->groupBy('user_id'));
        $coDelIds = ($allCoDelsByUser->get($user) ?? collect())->pluck('kpi_delegation_id')->map(fn ($id) => (int) $id)->all();
        $allDelegations = WorkReadCache::remember('kpi-delegations:all', fn () => DB::table('kpi_delegations')->get());
        $delegations = $allDelegations->filter(fn ($d) => (int) $d->assignee_id === $user || in_array((int) $d->id, $coDelIds, true))->values();
        $result = [];
        if ($delegations->isNotEmpty()) {
            $plansById = WorkReadCache::remember('plans:all-by-id', fn () => DB::table('performance_plans')->get()->keyBy('id'));
            foreach ($delegations->pluck('plan_id')->unique() as $planId) {
                $plan = $plansById->get($planId);
                if (! $plan) {
                    continue;
                }
                foreach ($this->summaries($this->rowsForPlan($plan, $delegations->where('plan_id', $plan->id)->pluck('kpi_code')->all()), $delegations) as $summary) {
                    if ($summary['delegation']) {
                        $result[] = app(KpiHandoffController::class)->decorate($summary);
                    }
                }
            }
        }

        return [...$result, ...app(KpiHandoffController::class)->forRecipient($user)];
    }

    public function assign(Request $request): JsonResponse
    {
        abort_unless($request->user()?->is_active && ($request->user()->system_role === 'member' || RequirePlanningAccess::canEdit($request->user()) && $request->is('api/planning/work/*')), 403);
        $data = $request->validate([
            'plan_id' => ['required', 'integer'], 'kpi_code' => ['required', 'string', 'max:64'],
            'source_revision' => ['required', 'integer', 'min:1'], 'version' => ['required', 'integer', 'min:0'],
            'assignee_id' => ['required_without:assignee_ids', 'nullable', 'integer'],
            'assignee_ids' => ['sometimes', 'array', 'min:1', 'max:10'],
            'assignee_ids.*' => ['integer'],
            'due_date' => ['nullable', 'date_format:Y-m-d'],
            'instructions' => ['nullable', 'string', 'max:1000'], 'proposed_personal_weight' => ['nullable', 'numeric', 'between:0,1'],
        ]);
        $assignees = array_values(array_unique(array_map('intval', ! empty($data['assignee_ids']) ? $data['assignee_ids'] : [$data['assignee_id']])));
        DB::transaction(function () use ($request, $data, $assignees): void {
            $plan = DB::table('performance_plans')->where('id', $data['plan_id'])->lockForUpdate()->first();
            abort_unless($plan && ((int) $plan->owner_id === $request->user()->id || RequirePlanningAccess::canEdit($request->user()) && RequirePlanningAccess::canManagePlan($request->user(), (int) $plan->id)), 403);
            abort_unless((int) $plan->published_revision === (int) $data['source_revision'], 409, 'The published plan changed. Refresh before assigning this KPI.');
            $kpi = collect($this->summaries(app(HofWorkController::class)->activities($plan), collect()))->firstWhere('kpi_code', $data['kpi_code']);
            abort_unless($kpi, 422, 'Choose a current published KPI.');
            if (RequirePlanningAccess::canEdit($request->user())) {
                abort_unless(RequirePlanningAccess::canManageWork($request->user(), (int) $plan->id, (int) $kpi['department_id']), 403);
            }
            $this->saveKpiDelegation($request, $plan, $kpi, $assignees, $data, (int) $data['version'], false);
        });

        return response()->json(['message' => count($assignees) > 1 ? 'KPI shared among '.count($assignees).' co-owners.' : 'KPI assigned. Individual activity overrides were preserved.']);
    }

    public function assignKpa(Request $request): JsonResponse
    {
        abort_unless($request->user()?->is_active && ($request->user()->system_role === 'member' || RequirePlanningAccess::canEdit($request->user()) && $request->is('api/planning/work/*')), 403);
        $data = $request->validate([
            'plan_id' => ['required', 'integer'],
            'kpa_code' => ['required_without:category', 'nullable', 'string', 'max:64'],
            'category' => ['required_without:kpa_code', 'nullable', 'string', 'max:100'],
            'source_revision' => ['required', 'integer', 'min:1'],
            'assignee_id' => ['required_without:assignee_ids', 'nullable', 'integer'],
            'assignee_ids' => ['sometimes', 'array', 'min:1', 'max:10'],
            'assignee_ids.*' => ['integer'],
            'due_date' => ['nullable', 'date_format:Y-m-d'],
            'instructions' => ['nullable', 'string', 'max:1000'],
            'override_existing' => ['sometimes', 'boolean'],
        ]);
        $assignees = array_values(array_unique(array_map('intval', ! empty($data['assignee_ids']) ? $data['assignee_ids'] : [$data['assignee_id']])));
        $count = DB::transaction(function () use ($request, $data, $assignees): int {
            $plan = DB::table('performance_plans')->where('id', $data['plan_id'])->lockForUpdate()->first();
            abort_unless($plan && ((int) $plan->owner_id === $request->user()->id || RequirePlanningAccess::canEdit($request->user()) && RequirePlanningAccess::canManagePlan($request->user(), (int) $plan->id)), 403);
            abort_unless((int) $plan->published_revision === (int) $data['source_revision'], 409, 'The published plan changed. Refresh before assigning.');
            $allKpis = collect($this->summaries(app(HofWorkController::class)->activities($plan), collect()));
            $matching = $allKpis->filter(function (array $kpi) use ($data): bool {
                if (! empty($data['kpa_code'])) {
                    return $kpi['kpa_code'] === $data['kpa_code'];
                }

                return strtolower(trim((string) ($kpi['kpa_category'] ?? ''))) === strtolower(trim((string) $data['category']));
            })->values();
            abort_if($matching->isEmpty(), 422, 'No matching published KPIs found for this Balanced Scorecard / KPA.');
            $override = (bool) ($data['override_existing'] ?? false);
            foreach ($matching as $kpi) {
                if (RequirePlanningAccess::canEdit($request->user())) {
                    abort_unless(RequirePlanningAccess::canManageWork($request->user(), (int) $plan->id, (int) $kpi['department_id']), 403);
                }
                $this->saveKpiDelegation($request, $plan, $kpi, $assignees, $data, null, $override);
            }

            return $matching->count();
        });

        $scopeLabel = ! empty($data['category']) ? $data['category'].' Balanced Scorecard' : 'KPA';

        return response()->json(['message' => $scopeLabel.' ('.$count.' KPI'.($count === 1 ? '' : 's').') assigned to '.count($assignees).' '.(count($assignees) === 1 ? 'person' : 'co-owners').'.']);
    }

    private function saveKpiDelegation(Request $request, object $plan, array $kpi, array $assignees, array $data, ?int $expectedVersion, bool $overrideExisting): void
    {
        $hof = app(HofWorkController::class);
        $activeHof = DB::table('department_memberships as m')->join('departments as d', 'd.id', '=', 'm.department_id')
            ->where('m.user_id', $plan->owner_id)->where('m.department_id', $kpi['department_id'])->where('m.responsibility', 'hof')->where('d.is_active', true)->exists();
        $rolesByUser = [];
        foreach ($assignees as $uid) {
            $memberRole = $hof->recipientRole((int) $plan->owner_id, $uid, $kpi['department_id']);
            abort_unless($activeHof && $memberRole !== null, 422, 'Choose yourself or eligible managers/employees in this department.');
            $rolesByUser[$uid] = $memberRole;
        }
        $primaryId = $assignees[0];
        $role = $rolesByUser[$primaryId];
        $old = DB::table('kpi_delegations')->where('plan_id', $plan->id)->where('kpi_code', $kpi['kpi_code'])->lockForUpdate()->first();
        if ($expectedVersion !== null) {
            abort_unless((int) ($old->version ?? 0) === $expectedVersion, 409, 'This KPI delegation changed. Refresh before saving.');
        }
        $changed = $old && ((int) $old->assignee_id !== $primaryId || $old->source_signature !== $kpi['source_signature'] || $old->recipient_role !== $role);
        $attributes = ['owner_id' => $plan->owner_id, 'assignee_id' => $primaryId, 'department_id' => $kpi['department_id'], 'recipient_role' => $role,
            'source_revision' => $plan->published_revision, 'source_signature' => $kpi['source_signature'], 'version' => ($old->version ?? 0) + 1,
            'generation' => ($old->generation ?? 1) + ($changed ? 1 : 0), 'due_date' => $data['due_date'] ?? null, 'instructions' => $data['instructions'] ?? null, 'updated_at' => now()];
        if ($old) {
            DB::table('kpi_delegations')->where('id', $old->id)->update($attributes);
            $id = $old->id;
        } else {
            $id = DB::table('kpi_delegations')->insertGetId([...$attributes, 'plan_id' => $plan->id, 'kpi_code' => $kpi['kpi_code'], 'created_at' => now()]);
        }
        $delegation = DB::table('kpi_delegations')->find($id);
        $prevCoOwners = DB::table('kpi_delegation_co_owners')->where('kpi_delegation_id', $id)->pluck('user_id')->map(fn ($uid) => (int) $uid)->all();
        DB::table('kpi_delegation_co_owners')->where('kpi_delegation_id', $id)->delete();
        foreach ($assignees as $uid) {
            DB::table('kpi_delegation_co_owners')->insert([
                'kpi_delegation_id' => $id,
                'user_id' => $uid,
                'recipient_role' => $rolesByUser[$uid],
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            if ($uid !== (int) $request->user()->id && (! $old || $changed || ! in_array($uid, $prevCoOwners, true) || $old->due_date != $attributes['due_date'] || $old->instructions !== $attributes['instructions'])) {
                $sharedLabel = count($assignees) > 1 ? ' (shared with '.count($assignees).' co-owners)' : '';
                NotificationController::send($uid, 'kpi-assigned:'.$id.':'.$delegation->version.':'.$uid, 'assignment', 'KPI assigned or updated'.$sharedLabel.': '.$kpi['kpi_title'], ['workspace' => 'delivery', 'page' => $rolesByUser[$uid] === 'employee' ? 'tasks' : 'kpis', 'search' => $kpi['kpi_title']]);
            }
        }
        foreach ($kpi['activities'] as $activity) {
            $assignment = DB::table('work_assignments')->where('plan_id', $plan->id)->where('activity_code', $activity['activity_code'])->first();
            if (! $overrideExisting && $assignment && $assignment->ownership_mode === 'activity') {
                DB::table('work_assignments')->where('id', $assignment->id)->update(['delegation_id' => $id, 'version' => $assignment->version + 1, 'updated_at' => now()]);

                continue;
            }
            $hof->writeAssignment($request, $plan, $activity, $primaryId, $data, $delegation, true, $assignees);
        }
        if (isset($data['proposed_personal_weight'])) {
            app(PersonalAllocationController::class)->proposeWeight($request->user()->id, $primaryId, 'kpi:'.$id.':'.$delegation->generation, (float) $data['proposed_personal_weight']);
        }
        DB::table('admin_activity')->insert(['actor_id' => $request->user()->id, 'action' => 'kpi.delegated', 'subject' => $kpi['kpi_code'], 'before_data' => $old ? json_encode($old) : null, 'after_data' => json_encode([...$attributes, 'co_owner_ids' => $assignees]), 'created_at' => now()]);
    }
}
