<?php

namespace App\Http\Controllers;

use App\Http\Middleware\RequirePlanningAccess;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class KpiAlignmentController extends Controller
{
    public function hasAlignments(int $planId, string $kpiCode): bool
    {
        return WorkReadCache::kpiAlignmentsByParent()->has($planId.':'.$kpiCode);
    }

    public function effectiveKpiProgress(int $planId, string $kpiCode, string $field = 'confirmed_progress', array $visited = []): float
    {
        $key = $planId.':'.$kpiCode;
        if ($visited === []) {
            return WorkReadCache::remember('kpi-effective:'.$key.':'.$field, fn (): float => $this->computeEffectiveKpiProgress($planId, $kpiCode, $field, []));
        }

        return $this->computeEffectiveKpiProgress($planId, $kpiCode, $field, $visited);
    }

    private function computeEffectiveKpiProgress(int $planId, string $kpiCode, string $field, array $visited): float
    {
        $key = $planId.':'.$kpiCode;
        if (isset($visited[$key])) {
            return 0.0;
        }
        $visited[$key] = true;

        $ownProgress = $this->ownKpiProgress($planId, $kpiCode, $field);
        $links = WorkReadCache::kpiAlignmentsByParent()->get($key);
        if (! $links || $links->isEmpty()) {
            return round($ownProgress, 4);
        }

        $parentOwnWeight = (float) ($links->first()->parent_own_weight ?? 0);
        $rolled = $parentOwnWeight * $ownProgress;
        foreach ($links as $link) {
            $childProgress = $this->computeEffectiveKpiProgress(
                (int) $link->child_plan_id,
                (string) $link->child_kpi_code,
                $field,
                $visited
            );
            $rolled += (float) $link->weight * $childProgress;
        }

        return round(min(100.0, max(0.0, $rolled)), 4);
    }

    public function ownKpiProgress(int $planId, string $kpiCode, string $field = 'confirmed_progress'): float
    {
        $plan = WorkReadCache::publishedPlansById()->get($planId);
        if (! $plan) {
            return 0.0;
        }
        $rows = app(KpiAssignmentController::class)->rowsForPlan($plan, [$kpiCode]);
        if ($rows === []) {
            return 0.0;
        }
        $sum = 0.0;
        foreach ($rows as $row) {
            $valid = ! ($row['source_changed'] ?? false) && ($row['assignee_eligible'] ?? true);
            $assignment = $row['assignment'] ?? null;
            $val = $valid && $assignment ? (float) ($assignment->{$field} ?? 0) : 0.0;
            $sum += ((float) $row['activity_weight']) * $val;
        }

        return round($sum, 4);
    }

    public function parentAlignmentsForChild(int $planId, string $kpiCode): array
    {
        $links = WorkReadCache::kpiAlignmentsByChild()->get($planId.':'.$kpiCode);
        if (! $links || $links->isEmpty()) {
            return [];
        }
        $plansById = WorkReadCache::publishedPlansById();
        $ownerIds = $links->map(fn ($l) => (int) ($plansById->get((int) $l->parent_plan_id)->owner_id ?? 0))
            ->filter()->unique()->values()->all();
        $usersById = $ownerIds === []
            ? collect()
            : DB::table('users')
                ->whereIn('id', $ownerIds)
                ->get(['id', 'name', 'employee_number', 'designation'])
                ->keyBy('id');
        $result = [];
        foreach ($links as $link) {
            $parentPlan = $plansById->get((int) $link->parent_plan_id);
            if (! $parentPlan) {
                continue;
            }
            $parentMeta = $this->kpiMetadata($parentPlan, (string) $link->parent_kpi_code);
            $owner = $usersById->get((int) $parentPlan->owner_id);
            $result[] = [
                'alignment_id' => (int) $link->id,
                'parent_plan_id' => (int) $link->parent_plan_id,
                'parent_kpi_code' => (string) $link->parent_kpi_code,
                'parent_kpi_title' => $parentMeta['kpi_title'] ?? (string) $link->parent_kpi_code,
                'parent_kpa_title' => $parentMeta['kpa_title'] ?? '',
                'parent_owner_id' => (int) $parentPlan->owner_id,
                'parent_owner_name' => $owner->name ?? 'Supervisor',
                'parent_owner_epf' => $owner->employee_number ?? '',
                'weight' => round((float) $link->weight, 4),
                'weight_pct' => round((float) $link->weight * 100, 2),
            ];
        }

        return $result;
    }

    public function workspace(Request $request): JsonResponse
    {
        $actor = $request->user();
        abort_unless($actor && $actor->is_active, 403);
        $data = $request->validate([
            'year' => ['nullable', 'integer', 'between:2000,2100'],
            'plan_id' => ['nullable', 'integer', 'min:1'],
            'kpi_code' => ['nullable', 'string', 'max:64'],
        ]);

        if (isset($data['plan_id'], $data['kpi_code'])) {
            return $this->detailForParentKpi($actor, (int) $data['plan_id'], (string) $data['kpi_code']);
        }

        $year = (int) ($data['year'] ?? now()->year);
        $plans = WorkReadCache::publishedPlansById()->where('year', $year)->values();
        $usersById = WorkReadCache::remember('shared:users-basic', fn () => DB::table('users')
            ->get(['id', 'name', 'employee_number', 'designation'])
            ->keyBy('id'));
        $deptsById = DB::table('departments')->where('is_active', true)->get(['id', 'name', 'code'])->keyBy('id');
        $byParent = WorkReadCache::kpiAlignmentsByParent();

        $parentKpis = [];
        foreach ($plans as $plan) {
            foreach ($this->planKpis($plan) as $kpi) {
                $deptId = (int) $kpi['department_id'];
                if (! $this->canViewKpi($actor, $plan, $deptId)) {
                    continue;
                }
                $key = $plan->id.':'.$kpi['kpi_code'];
                $links = $byParent->get($key) ?? collect();
                $owner = $usersById->get((int) $plan->owner_id);
                $dept = $deptsById->get($deptId);
                $parentKpis[] = [
                    'plan_id' => (int) $plan->id,
                    'plan_code' => $plan->code,
                    'year' => (int) $plan->year,
                    'department_id' => $deptId,
                    'department_name' => $dept->name ?? 'Department',
                    'owner_id' => (int) $plan->owner_id,
                    'owner_name' => $owner->name ?? 'Owner',
                    'owner_epf' => $owner->employee_number ?? '',
                    'category' => $kpi['kpa_category'] ?? 'General',
                    'kpa_code' => $kpi['kpa_code'],
                    'kpa_title' => $kpi['kpa_title'],
                    'kpi_code' => $kpi['kpi_code'],
                    'kpi_title' => $kpi['kpi_title'],
                    'weight_pct' => round((float) $kpi['personal_weight'] * 100, 2),
                    'own_progress' => round($this->ownKpiProgress((int) $plan->id, $kpi['kpi_code']), 2),
                    'effective_progress' => round($this->effectiveKpiProgress((int) $plan->id, $kpi['kpi_code']), 2),
                    'linked_count' => $links->count(),
                    'parent_own_weight' => $links->isNotEmpty() ? round((float) $links->first()->parent_own_weight, 4) : 0.0,
                    'can_edit' => $this->canEditAlignment($actor, $plan, $deptId),
                ];
            }
        }

        return response()->json([
            'year' => $year,
            'kpis' => $parentKpis,
        ]);
    }

    private function detailForParentKpi(object $actor, int $planId, string $kpiCode): JsonResponse
    {
        $plan = WorkReadCache::publishedPlansById()->get($planId);
        abort_unless($plan, 404, 'Published performance plan not found.');
        $meta = $this->kpiMetadata($plan, $kpiCode);
        abort_unless($meta !== null, 404, 'KPI not found in published plan.');
        $deptId = (int) $meta['department_id'];
        abort_unless($this->canViewKpi($actor, $plan, $deptId), 403, 'You are not authorized to view alignment for this KPI.');

        $canEdit = $this->canEditAlignment($actor, $plan, $deptId);
        $memberships = WorkReadCache::allMemberships();
        $parentKey = $planId.':'.$kpiCode;
        $links = WorkReadCache::kpiAlignmentsByParent()->get($parentKey) ?? collect();
        $plansById = WorkReadCache::publishedPlansById();
        $eligibleUserIds = $this->subordinateUserIds((int) $plan->owner_id, $deptId);

        $neededUserIds = array_values(array_unique(array_filter([
            (int) $plan->owner_id,
            ...$eligibleUserIds,
            ...$links->map(fn ($l) => (int) ($plansById->get((int) $l->child_plan_id)->owner_id ?? 0))->all(),
        ])));
        $usersById = $neededUserIds === []
            ? collect()
            : DB::table('users')
                ->whereIn('id', $neededUserIds)
                ->get(['id', 'name', 'employee_number', 'designation'])
                ->keyBy('id');
        $parentOwner = $usersById->get((int) $plan->owner_id);

        $currentLinks = [];
        foreach ($links as $link) {
            $childPlan = $plansById->get((int) $link->child_plan_id);
            $childMeta = $childPlan ? $this->kpiMetadata($childPlan, (string) $link->child_kpi_code) : null;
            $childOwner = $childPlan ? $usersById->get((int) $childPlan->owner_id) : null;
            $currentLinks[] = [
                'id' => (int) $link->id,
                'child_plan_id' => (int) $link->child_plan_id,
                'child_kpi_code' => (string) $link->child_kpi_code,
                'child_kpa_title' => $childMeta['kpa_title'] ?? '',
                'child_kpi_title' => $childMeta['kpi_title'] ?? (string) $link->child_kpi_code,
                'child_category' => $childMeta['kpa_category'] ?? 'General',
                'child_owner_id' => $childPlan ? (int) $childPlan->owner_id : null,
                'child_owner_name' => $childOwner->name ?? 'Employee',
                'child_owner_epf' => $childOwner->employee_number ?? '',
                'child_owner_designation' => $childOwner->designation ?? '',
                'weight' => round((float) $link->weight, 4),
                'weight_pct' => round((float) $link->weight * 100, 2),
                'effective_progress' => round($this->effectiveKpiProgress((int) $link->child_plan_id, (string) $link->child_kpi_code), 2),
            ];
        }

        // Gather all eligible subordinate KPIs from published plans in the same year & department
        $eligibleChildren = [];
        $parentCategoryLower = mb_strtolower(trim((string) ($meta['kpa_category'] ?? '')));

        foreach ($plansById->where('year', (int) $plan->year) as $candidatePlan) {
            $candidateOwnerId = (int) $candidatePlan->owner_id;
            if ($candidateOwnerId === (int) $plan->owner_id || ! in_array($candidateOwnerId, $eligibleUserIds, true)) {
                continue;
            }
            $candidateOwner = $usersById->get($candidateOwnerId);
            $mem = $memberships->get($candidateOwnerId.':'.$deptId);
            foreach ($this->planKpis($candidatePlan) as $cKpi) {
                if ((int) $cKpi['department_id'] !== $deptId) {
                    continue;
                }
                if ($this->wouldCreateCycle((int) $plan->year, $planId, $kpiCode, [(int) $candidatePlan->id.':'.$cKpi['kpi_code']])) {
                    continue;
                }
                $cCat = (string) ($cKpi['kpa_category'] ?? 'General');
                $sameCat = $parentCategoryLower !== '' && mb_strtolower(trim($cCat)) === $parentCategoryLower;
                $eligibleChildren[] = [
                    'child_plan_id' => (int) $candidatePlan->id,
                    'child_plan_code' => $candidatePlan->code,
                    'child_kpi_code' => $cKpi['kpi_code'],
                    'child_kpa_code' => $cKpi['kpa_code'],
                    'child_kpa_title' => $cKpi['kpa_title'],
                    'child_kpi_title' => $cKpi['kpi_title'],
                    'child_category' => $cCat,
                    'same_category' => $sameCat,
                    'child_weight_pct' => round((float) $cKpi['personal_weight'] * 100, 2),
                    'owner_id' => $candidateOwnerId,
                    'owner_name' => $candidateOwner->name ?? 'Employee',
                    'owner_epf' => $candidateOwner->employee_number ?? '',
                    'owner_designation' => $candidateOwner->designation ?? '',
                    'owner_responsibility' => $mem->responsibility ?? 'employee',
                    'effective_progress' => round($this->effectiveKpiProgress((int) $candidatePlan->id, $cKpi['kpi_code']), 2),
                ];
            }
        }

        usort($eligibleChildren, function (array $a, array $b): int {
            if ($a['same_category'] !== $b['same_category']) {
                return $a['same_category'] ? -1 : 1;
            }
            $nameCmp = strcmp($a['owner_name'], $b['owner_name']);

            return $nameCmp !== 0 ? $nameCmp : strcmp($a['child_kpi_code'], $b['child_kpi_code']);
        });

        return response()->json([
            'can_edit' => $canEdit,
            'parent' => [
                'plan_id' => $planId,
                'plan_code' => $plan->code,
                'year' => (int) $plan->year,
                'department_id' => $deptId,
                'owner_id' => (int) $plan->owner_id,
                'owner_name' => $parentOwner->name ?? 'Supervisor',
                'owner_epf' => $parentOwner->employee_number ?? '',
                'category' => $meta['kpa_category'] ?? 'General',
                'kpa_code' => $meta['kpa_code'],
                'kpa_title' => $meta['kpa_title'],
                'kpi_code' => $kpiCode,
                'kpi_title' => $meta['kpi_title'],
                'weight_pct' => round((float) $meta['personal_weight'] * 100, 2),
                'own_progress' => round($this->ownKpiProgress($planId, $kpiCode), 2),
                'effective_progress' => round($this->effectiveKpiProgress($planId, $kpiCode), 2),
                'parent_own_weight' => $links->isNotEmpty() ? round((float) $links->first()->parent_own_weight, 4) : 0.0,
            ],
            'current_links' => $currentLinks,
            'eligible_children' => $eligibleChildren,
            'aligned_to_parents' => $this->parentAlignmentsForChild($planId, $kpiCode),
        ]);
    }

    public function sync(Request $request): JsonResponse
    {
        $actor = $request->user();
        abort_unless($actor && $actor->is_active, 403);
        $data = $request->validate([
            'parent_plan_id' => ['required', 'integer', 'min:1'],
            'parent_kpi_code' => ['required', 'string', 'max:64'],
            'parent_own_weight' => ['nullable', 'numeric', 'between:0,1'],
            'links' => ['present', 'array', 'max:30'],
            'links.*.child_plan_id' => ['required', 'integer', 'min:1'],
            'links.*.child_kpi_code' => ['required', 'string', 'max:64'],
            'links.*.weight' => ['required', 'numeric', 'between:0.0001,1'],
        ]);

        $parentPlan = DB::table('performance_plans')->where('id', $data['parent_plan_id'])->whereNotNull('published_revision')->first();
        abort_unless($parentPlan, 404, 'Parent performance plan must be published before linking KPIs.');
        $parentMeta = $this->kpiMetadata($parentPlan, (string) $data['parent_kpi_code']);
        abort_unless($parentMeta !== null, 422, 'Parent KPI not found in the published plan.');
        $deptId = (int) $parentMeta['department_id'];

        abort_unless($this->canEditAlignment($actor, $parentPlan, $deptId), 403, 'Only Plan Editors, Department HOFs, or the Immediate Supervisor can manage KPI alignments.');

        $linksInput = $data['links'];
        $parentOwnWeight = $linksInput === [] ? 0.0 : round((float) ($data['parent_own_weight'] ?? 0), 4);
        $year = (int) $parentPlan->year;
        $parentPlanId = (int) $parentPlan->id;
        $parentKpiCode = (string) $data['parent_kpi_code'];

        $subordinates = $this->subordinateUserIds((int) $parentPlan->owner_id, $deptId);
        $seen = [];
        $childKeys = [];
        $weightSum = $parentOwnWeight;

        foreach ($linksInput as $index => $item) {
            $childPlanId = (int) $item['child_plan_id'];
            $childKpiCode = (string) $item['child_kpi_code'];
            $childKey = $childPlanId.':'.$childKpiCode;
            if (isset($seen[$childKey])) {
                throw ValidationException::withMessages(['links' => 'Each subordinate KPI can only be linked once under the same supervisor KPI.']);
            }
            $seen[$childKey] = true;

            if ($childPlanId === $parentPlanId && $childKpiCode === $parentKpiCode) {
                throw ValidationException::withMessages(['links' => 'A KPI cannot be linked to itself.']);
            }

            $childPlan = DB::table('performance_plans')->where('id', $childPlanId)->whereNotNull('published_revision')->first();
            if (! $childPlan || (int) $childPlan->year !== $year) {
                throw ValidationException::withMessages(["links.{$index}" => 'Linked subordinate plans must be published in the same year.']);
            }

            if ((int) $childPlan->owner_id === (int) $parentPlan->owner_id) {
                throw ValidationException::withMessages(["links.{$index}" => 'A person cannot link their own KPI to another of their own KPIs.']);
            }

            $childMeta = $this->kpiMetadata($childPlan, $childKpiCode);
            if (! $childMeta || (int) $childMeta['department_id'] !== $deptId) {
                throw ValidationException::withMessages(["links.{$index}" => 'Linked KPIs must belong to the same department.']);
            }

            if (! in_array((int) $childPlan->owner_id, $subordinates, true)) {
                throw ValidationException::withMessages(["links.{$index}" => 'You can only link KPIs owned by team members reporting to this KPI owner in this department.']);
            }

            $weightSum += round((float) $item['weight'], 4);
            $childKeys[] = $childKey;
        }

        if ($linksInput !== [] && abs($weightSum - 1.0) > 0.0005) {
            throw ValidationException::withMessages(['links' => 'Linked team KPI weights (plus supervisor own-work weight) must total exactly 100%. Found '.round($weightSum * 100, 2).'%.']);
        }

        DB::transaction(function () use ($actor, $year, $deptId, $parentPlanId, $parentKpiCode, $parentOwnWeight, $linksInput, $childKeys): void {
            DB::table('performance_plans')->where('id', $parentPlanId)->lockForUpdate()->first();
            if ($childKeys !== [] && $this->wouldCreateCycle($year, $parentPlanId, $parentKpiCode, $childKeys)) {
                throw ValidationException::withMessages(['links' => 'Circular KPI alignment detected. Choose downward reporting KPIs only.']);
            }
            $before = DB::table('kpi_alignments')
                ->where('parent_plan_id', $parentPlanId)
                ->where('parent_kpi_code', $parentKpiCode)
                ->get(['child_plan_id', 'child_kpi_code', 'weight', 'parent_own_weight'])
                ->all();

            DB::table('kpi_alignments')
                ->where('parent_plan_id', $parentPlanId)
                ->where('parent_kpi_code', $parentKpiCode)
                ->delete();

            $now = now();
            foreach ($linksInput as $item) {
                DB::table('kpi_alignments')->insert([
                    'year' => $year,
                    'department_id' => $deptId,
                    'parent_plan_id' => $parentPlanId,
                    'parent_kpi_code' => $parentKpiCode,
                    'child_plan_id' => (int) $item['child_plan_id'],
                    'child_kpi_code' => (string) $item['child_kpi_code'],
                    'weight' => round((float) $item['weight'], 4),
                    'parent_own_weight' => $parentOwnWeight,
                    'created_by' => $actor->id,
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
            }

            DB::table('admin_activity')->insert([
                'actor_id' => $actor->id,
                'action' => 'kpi_alignment.synced',
                'subject' => "Plan #{$parentPlanId} · {$parentKpiCode}",
                'before_data' => json_encode($before),
                'after_data' => json_encode([
                    'parent_own_weight' => $parentOwnWeight,
                    'links' => $linksInput,
                ]),
                'created_at' => $now,
            ]);
        });

        return response()->json([
            'message' => $linksInput === [] ? 'All linked team KPIs were removed.' : 'KPI alignment saved successfully.',
            'effective_progress' => round($this->effectiveKpiProgress($parentPlanId, $parentKpiCode), 2),
            'linked_count' => count($linksInput),
        ]);
    }

    public function destroy(Request $request, int $alignment): JsonResponse
    {
        $actor = $request->user();
        abort_unless($actor && $actor->is_active, 403);
        $record = DB::table('kpi_alignments')->find($alignment);
        abort_unless($record, 404, 'KPI alignment not found.');
        $parentPlan = DB::table('performance_plans')->find($record->parent_plan_id);
        abort_unless($parentPlan, 404);
        abort_unless($this->canEditAlignment($actor, $parentPlan, (int) $record->department_id), 403, 'You cannot remove this KPI alignment.');

        DB::transaction(function () use ($actor, $record): void {
            DB::table('performance_plans')->where('id', $record->parent_plan_id)->lockForUpdate()->first();
            DB::table('kpi_alignments')->where('id', $record->id)->delete();

            // Re-balance remaining siblings + parent_own_weight to exact 1.0000 if any siblings remain
            $siblings = DB::table('kpi_alignments')
                ->where('parent_plan_id', $record->parent_plan_id)
                ->where('parent_kpi_code', $record->parent_kpi_code)
                ->orderBy('id')
                ->lockForUpdate()
                ->get();
            if ($siblings->isNotEmpty()) {
                $ownW = (float) ($siblings->first()->parent_own_weight ?? 0);
                $remainingTarget = max(0.0, 1.0 - $ownW);
                $sibSum = (float) $siblings->sum('weight');
                $allocated = 0.0;
                $lastIdx = $siblings->count() - 1;
                foreach ($siblings->values() as $idx => $sib) {
                    if ($idx === $lastIdx) {
                        $newW = round(max(0.0001, $remainingTarget - $allocated), 4);
                    } else {
                        $ratio = $sibSum > 0 ? ((float) $sib->weight / $sibSum) : (1.0 / $siblings->count());
                        $newW = round($remainingTarget * $ratio, 4);
                        $allocated += $newW;
                    }
                    DB::table('kpi_alignments')->where('id', $sib->id)->update(['weight' => $newW, 'updated_at' => now()]);
                }
            }

            DB::table('admin_activity')->insert([
                'actor_id' => $actor->id,
                'action' => 'kpi_alignment.deleted',
                'subject' => "Plan #{$record->parent_plan_id} · {$record->parent_kpi_code}",
                'before_data' => json_encode($record),
                'created_at' => now(),
            ]);
        });

        return response()->json(['message' => 'KPI alignment removed.']);
    }

    /**
     * Phase 4: Root-Cause Drill-Down ("Trace / Bottleneck Inspector").
     * Works for both KPI-to-KPI linked hierarchies and Top-Down delegated activities/tasks.
     */
    public function trace(Request $request): JsonResponse
    {
        $actor = $request->user();
        abort_unless($actor && $actor->is_active, 403);
        $data = $request->validate([
            'plan_id' => ['required', 'integer', 'min:1'],
            'kpi_code' => ['required', 'string', 'max:64'],
        ]);

        $planId = (int) $data['plan_id'];
        $kpiCode = (string) $data['kpi_code'];
        $plan = WorkReadCache::publishedPlansById()->get($planId);
        abort_unless($plan, 404, 'Published performance plan not found.');
        $meta = $this->kpiMetadata($plan, $kpiCode);
        abort_unless($meta !== null, 404, 'KPI not found in published plan.');
        abort_unless($this->canViewKpi($actor, $plan, (int) $meta['department_id']), 403, 'You are not authorized to inspect this KPI trace.');

        $usersById = WorkReadCache::remember('shared:users-basic', fn () => DB::table('users')
            ->get(['id', 'name', 'employee_number', 'designation'])
            ->keyBy('id'));
        $deptsById = DB::table('departments')->get(['id', 'name', 'code'])->keyBy('id');
        $incidentsByTask = WorkReadCache::remember('trace:incidents-by-blocked-task', fn () => DB::table('service_incidents as i')
            ->join('departments as d', 'd.id', '=', 'i.responsible_department_id')
            ->whereNotNull('i.blocked_task_id')
            ->whereNotIn('i.status', ['disputed'])
            ->orderByDesc('i.id')
            ->get(['i.id', 'i.blocked_task_id', 'i.title', 'i.status', 'i.severity', 'd.name as responsible_department_name'])
            ->groupBy('blocked_task_id'));
        $deductionsByTargetTask = WorkReadCache::remember('trace:deductions-by-target-task', fn () => DB::table('service_incidents')
            ->where('status', 'closed')
            ->where('deduction_pct', '>', 0)
            ->whereNotNull('target_task_id')
            ->orderByDesc('id')
            ->get(['id', 'target_task_id', 'work_assignment_id', 'title', 'deduction_pct', 'deduction_reason', 'responsible_user_id'])
            ->groupBy('target_task_id'));
        $deductionsByAsgn = WorkReadCache::remember('trace:deductions-by-asgn', fn () => DB::table('service_incidents')
            ->where('status', 'closed')
            ->where('deduction_pct', '>', 0)
            ->whereNull('target_task_id')
            ->whereNotNull('work_assignment_id')
            ->orderByDesc('id')
            ->get(['id', 'work_assignment_id', 'title', 'deduction_pct', 'deduction_reason', 'responsible_user_id'])
            ->groupBy('work_assignment_id'));

        $ctx = [
            'users' => $usersById,
            'depts' => $deptsById,
            'blocked_by_task' => $incidentsByTask,
            'deductions_by_task' => $deductionsByTargetTask,
            'deductions_by_asgn' => $deductionsByAsgn,
            'root_causes' => [],
        ];

        $tree = $this->buildKpiTraceNode($plan, $kpiCode, 1.0, 1.0, [], $ctx);

        // Sort flattened root causes by highest weighted score loss
        usort($ctx['root_causes'], fn (array $a, array $b): int => $b['impact_loss_pct'] <=> $a['impact_loss_pct']);

        return response()->json([
            'year' => (int) $plan->year,
            'generated_at' => now('Asia/Colombo')->format('Y-m-d H:i'),
            'tree' => $tree,
            'root_causes' => array_slice($ctx['root_causes'], 0, 10),
        ]);
    }

    private function buildKpiTraceNode(
        object $plan,
        string $kpiCode,
        float $weightInParent,
        float $chainWeight,
        array $visited,
        array &$ctx,
    ): array {
        $key = $plan->id.':'.$kpiCode;
        $meta = $this->kpiMetadata($plan, $kpiCode) ?? [
            'kpa_code' => '', 'kpa_title' => '', 'kpa_category' => 'General',
            'kpi_code' => $kpiCode, 'kpi_title' => $kpiCode, 'department_id' => 0,
        ];
        $owner = $ctx['users']->get((int) $plan->owner_id);
        $dept = $ctx['depts']->get((int) $meta['department_id']);
        $ownProgress = $this->ownKpiProgress((int) $plan->id, $kpiCode, 'confirmed_progress');
        $effectiveConfirmed = $this->effectiveKpiProgress((int) $plan->id, $kpiCode, 'confirmed_progress');
        $effectiveReported = $this->effectiveKpiProgress((int) $plan->id, $kpiCode, 'reported_progress');
        $links = WorkReadCache::kpiAlignmentsByParent()->get($key) ?? collect();
        $parentOwnWeight = $links->isNotEmpty() ? (float) ($links->first()->parent_own_weight ?? 0) : 1.0;

        $children = [];
        $nodeBottlenecks = [];

        if (! isset($visited[$key])) {
            $visited[$key] = true;

            // 1. Linked subordinate KPIs (KPI-to-KPI alignment tree)
            $plansById = WorkReadCache::publishedPlansById();
            foreach ($links as $link) {
                $childPlan = $plansById->get((int) $link->child_plan_id);
                if (! $childPlan) {
                    continue;
                }
                $w = (float) $link->weight;
                $children[] = $this->buildKpiTraceNode(
                    $childPlan,
                    (string) $link->child_kpi_code,
                    $w,
                    $chainWeight * $w,
                    $visited,
                    $ctx
                );
            }

            // 2. Own KPI activities & delegated tasks (always included when no links OR when parent_own_weight > 0)
            if ($links->isEmpty() || $parentOwnWeight > 0) {
                $activityRows = app(KpiAssignmentController::class)->rowsForPlan($plan, [$kpiCode]);
                foreach ($activityRows as $row) {
                    $actShare = $parentOwnWeight * (float) $row['activity_weight'];
                    $children[] = $this->buildActivityTraceNode($plan, $row, $actShare, $chainWeight * $actShare, $ctx);
                }
            }
        }

        if ($children === [] && $effectiveConfirmed < 100) {
            $nodeBottlenecks[] = [
                'code' => 'not_started',
                'severity' => 'high',
                'label' => 'No active work started',
                'detail' => 'No linked team KPIs or active activities recorded yet.',
            ];
        }

        return [
            'node_type' => 'kpi',
            'id' => 'kpi:'.$key,
            'plan_id' => (int) $plan->id,
            'plan_code' => $plan->code,
            'year' => (int) $plan->year,
            'department_id' => (int) $meta['department_id'],
            'department_name' => $dept->name ?? 'Department',
            'category' => $meta['kpa_category'] ?? 'General',
            'kpa_code' => $meta['kpa_code'] ?? '',
            'kpa_title' => $meta['kpa_title'] ?? '',
            'kpi_code' => $kpiCode,
            'title' => $meta['kpi_title'] ?? $kpiCode,
            'owner' => [
                'id' => (int) $plan->owner_id,
                'name' => $owner->name ?? 'Owner',
                'employee_number' => $owner->employee_number ?? '',
                'designation' => $owner->designation ?? '',
            ],
            'weight_pct' => round($weightInParent * 100, 2),
            'chain_weight_pct' => round($chainWeight * 100, 2),
            'own_progress' => round($ownProgress, 2),
            'parent_own_weight_pct' => round($parentOwnWeight * 100, 2),
            'confirmed_progress' => round($effectiveConfirmed, 2),
            'reported_progress' => round($effectiveReported, 2),
            'linked_count' => $links->count(),
            'bottlenecks' => $nodeBottlenecks,
            'children' => $children,
        ];
    }

    private function buildActivityTraceNode(
        object $plan,
        array $row,
        float $weightInParent,
        float $chainWeight,
        array &$ctx,
    ): array {
        $assignment = $row['assignment'] ?? null;
        $valid = $assignment && ! ($row['source_changed'] ?? false) && ($row['assignee_eligible'] ?? true);
        $confirmed = $valid ? (float) $assignment->confirmed_progress : 0.0;
        $reported = $valid ? (float) $assignment->reported_progress : 0.0;
        $assigneeId = $assignment ? (int) $assignment->assignee_id : (int) $plan->owner_id;
        $owner = $ctx['users']->get($assigneeId);
        $dueDate = $assignment?->due_date ? substr((string) $assignment->due_date, 0, 10) : ($row['due_date'] ?? null);

        $tasks = $assignment
            ? (WorkReadCache::activeTasksByAssignment()->get($assignment->id) ?? collect())
                ->filter(fn ($t) => (int) $t->generation === (int) $assignment->delivery_generation)
                ->sortBy('id')
                ->values()
            : collect();
        $rootTasks = $tasks->whereNull('parent_task_id')->values();
        $children = [];
        foreach ($rootTasks as $task) {
            $w = (float) $task->weight;
            $children[] = $this->buildTaskTraceNode($plan, $assignment, $task, $tasks, $w, $chainWeight * $w, $ctx);
        }

        $bottlenecks = [];
        if ($assignment) {
            foreach ($ctx['deductions_by_asgn']->get($assignment->id) ?? collect() as $ded) {
                $bottlenecks[] = [
                    'code' => 'deduction',
                    'severity' => 'high',
                    'label' => 'Deduction -'.round((float) $ded->deduction_pct, 1).'%',
                    'detail' => trim($ded->title.($ded->deduction_reason ? ' — '.$ded->deduction_reason : '')),
                ];
            }
        }
        if ($children === [] && $confirmed < 100) {
            if (! $assignment) {
                $b = [
                    'code' => 'not_started',
                    'severity' => 'high',
                    'label' => 'Not assigned / Not started',
                    'detail' => 'Activity has not been assigned or started yet.',
                ];
                $bottlenecks[] = $b;
                $this->pushRootCause($ctx, $b, $owner, $row['activity'], (int) $plan->year, $confirmed, $chainWeight);
            } elseif ($dueDate && $dueDate < now()->toDateString()) {
                $days = (int) now()->startOfDay()->diffInDays(Carbon::parse($dueDate)->startOfDay(), false);
                $lateDays = abs($days);
                $b = [
                    'code' => 'overdue',
                    'severity' => 'high',
                    'label' => "Overdue by {$lateDays} day".($lateDays === 1 ? '' : 's'),
                    'detail' => "Due {$dueDate}, confirmed at ".round($confirmed, 1).'%.',
                ];
                $bottlenecks[] = $b;
                $this->pushRootCause($ctx, $b, $owner, $row['activity'], (int) $plan->year, $confirmed, $chainWeight);
            }
        }

        return [
            'node_type' => 'activity',
            'id' => 'act:'.$plan->id.':'.$row['activity_code'],
            'plan_id' => (int) $plan->id,
            'activity_code' => $row['activity_code'],
            'title' => $row['activity'],
            'owner' => [
                'id' => $assigneeId,
                'name' => $owner->name ?? 'Unassigned',
                'employee_number' => $owner->employee_number ?? '',
                'designation' => $owner->designation ?? '',
            ],
            'due_date' => $dueDate,
            'weight_pct' => round($weightInParent * 100, 2),
            'chain_weight_pct' => round($chainWeight * 100, 2),
            'confirmed_progress' => round($confirmed, 2),
            'reported_progress' => round($reported, 2),
            'bottlenecks' => $bottlenecks,
            'children' => $children,
        ];
    }

    private function buildTaskTraceNode(
        object $plan,
        object $assignment,
        object $task,
        Collection $allTasks,
        float $weightInParent,
        float $chainWeight,
        array &$ctx,
    ): array {
        $owner = $ctx['users']->get((int) $task->assignee_id);
        $reviewer = $ctx['users']->get((int) $task->reviewer_id);
        $confirmed = (float) app(WorkChangeController::class)->effectiveProgress($task);
        $reported = (float) app(WorkChangeController::class)->effectiveProgress($task, 'reported_progress');
        $status = app(WorkChangeController::class)->displayStatus($task);
        $dueDate = $task->due_date ? substr((string) $task->due_date, 0, 10) : ($assignment->due_date ? substr((string) $assignment->due_date, 0, 10) : null);

        $subTasks = $allTasks->where('parent_task_id', $task->id)->values();
        $children = [];
        foreach ($subTasks as $child) {
            $w = (float) $child->weight;
            $children[] = $this->buildTaskTraceNode($plan, $assignment, $child, $allTasks, $w, $chainWeight * $w, $ctx);
        }

        $bottlenecks = [];
        $isLeaf = $children === [];

        // 1. Blocked by external department service incident
        foreach ($ctx['blocked_by_task']->get($task->id) ?? collect() as $inc) {
            $b = [
                'code' => 'blocked_external',
                'severity' => 'info',
                'label' => 'Protected — External incident',
                'detail' => "Blocked by {$inc->responsible_department_name}: {$inc->title} ({$inc->status})",
            ];
            $bottlenecks[] = $b;
            if ($isLeaf && $confirmed < 100) {
                $this->pushRootCause($ctx, $b, $owner, $task->title, (int) $plan->year, $confirmed, $chainWeight);
            }
        }

        // 2. Individual supervisor / incident deductions targeting this task
        foreach ($ctx['deductions_by_task']->get($task->id) ?? collect() as $ded) {
            $b = [
                'code' => 'deduction',
                'severity' => 'high',
                'label' => 'Supervisor deduction -'.round((float) $ded->deduction_pct, 1).'%',
                'detail' => trim($ded->title.($ded->deduction_reason ? ' — '.$ded->deduction_reason : '')),
            ];
            $bottlenecks[] = $b;
            if ($isLeaf) {
                $this->pushRootCause($ctx, $b, $owner, $task->title, (int) $plan->year, $confirmed, $chainWeight);
            }
        }

        if ($isLeaf) {
            $subs = WorkReadCache::submissionsByTask()->get($task->id) ?? collect();
            $latestSub = $subs->first();

            // 3. Awaiting manager review
            if ($status === 'submitted' || ($latestSub && $latestSub->decision === 'pending')) {
                $reviewerName = $reviewer->name ?? 'Supervisor';
                $submittedAt = $latestSub?->submitted_at ?? null;
                $waitingDays = $submittedAt
                    ? max(0, (int) Carbon::parse($submittedAt)->diffInDays(now()))
                    : 0;
                $b = [
                    'code' => 'awaiting_review',
                    'severity' => 'medium',
                    'label' => "Awaiting review by {$reviewerName}",
                    'detail' => $waitingDays > 0 ? "Submitted {$waitingDays} day(s) ago — pending supervisor approval." : 'Submitted today — pending supervisor approval.',
                ];
                $bottlenecks[] = $b;
                $this->pushRootCause($ctx, $b, $reviewer ?? $owner, $task->title, (int) $plan->year, $confirmed, $chainWeight);
            } elseif ($latestSub && $latestSub->decision === 'needs_changes') {
                // 4a. Changes requested
                $b = [
                    'code' => 'changes_requested',
                    'severity' => 'medium',
                    'label' => 'Changes requested by supervisor',
                    'detail' => $latestSub->review_note ?: 'Returned to assignee for revisions.',
                ];
                $bottlenecks[] = $b;
                $this->pushRootCause($ctx, $b, $owner, $task->title, (int) $plan->year, $confirmed, $chainWeight);
            } elseif ($latestSub && $latestSub->decision === 'approved' && $confirmed < 100) {
                // 4b. Partial approval / deduction during review
                $b = [
                    'code' => 'partial_score',
                    'severity' => 'medium',
                    'label' => 'Partial approval ('.round($confirmed, 1).'%)',
                    'detail' => $latestSub->review_note ?: 'Approved below 100% by supervisor.',
                ];
                $bottlenecks[] = $b;
                $this->pushRootCause($ctx, $b, $owner, $task->title, (int) $plan->year, $confirmed, $chainWeight);
            }

            // 5. Overdue or Not started
            if ($confirmed < 100 && $status !== 'submitted') {
                if ($dueDate && $dueDate < now()->toDateString()) {
                    $lateDays = abs((int) now()->startOfDay()->diffInDays(Carbon::parse($dueDate)->startOfDay(), false));
                    $b = [
                        'code' => 'overdue',
                        'severity' => 'high',
                        'label' => "Overdue by {$lateDays} day".($lateDays === 1 ? '' : 's'),
                        'detail' => "Due {$dueDate}, confirmed at ".round($confirmed, 1).'%.',
                    ];
                    $bottlenecks[] = $b;
                    $this->pushRootCause($ctx, $b, $owner, $task->title, (int) $plan->year, $confirmed, $chainWeight);
                } elseif ($reported <= 0 && $bottlenecks === []) {
                    $b = [
                        'code' => 'not_started',
                        'severity' => 'low',
                        'label' => 'Not started (0%)',
                        'detail' => 'No progress reported yet.',
                    ];
                    $bottlenecks[] = $b;
                    $this->pushRootCause($ctx, $b, $owner, $task->title, (int) $plan->year, $confirmed, $chainWeight);
                }
            }
        }

        return [
            'node_type' => 'task',
            'id' => 'task:'.$task->id,
            'task_id' => (int) $task->id,
            'title' => $task->title,
            'status' => $status,
            'owner' => [
                'id' => (int) $task->assignee_id,
                'name' => $owner->name ?? 'Assignee',
                'employee_number' => $owner->employee_number ?? '',
                'designation' => $owner->designation ?? '',
            ],
            'reviewer_name' => $reviewer->name ?? null,
            'due_date' => $dueDate,
            'weight_pct' => round($weightInParent * 100, 2),
            'chain_weight_pct' => round($chainWeight * 100, 2),
            'confirmed_progress' => round($confirmed, 2),
            'reported_progress' => round($reported, 2),
            'bottlenecks' => $bottlenecks,
            'children' => $children,
        ];
    }

    private function pushRootCause(
        array &$ctx,
        array $bottleneck,
        ?object $person,
        string $itemTitle,
        int $year,
        float $confirmed,
        float $chainWeight,
    ): void {
        $impactLoss = round((100.0 - min(100.0, max(0.0, $confirmed))) * $chainWeight, 2);
        $ctx['root_causes'][] = [
            'code' => $bottleneck['code'],
            'severity' => $bottleneck['severity'],
            'label' => $bottleneck['label'],
            'detail' => $bottleneck['detail'],
            'person_id' => $person ? (int) $person->id : null,
            'person_name' => $person->name ?? 'Unassigned',
            'person_epf' => $person->employee_number ?? '',
            'item_title' => $itemTitle,
            'year' => $year,
            'confirmed_progress' => round($confirmed, 2),
            'chain_weight_pct' => round($chainWeight * 100, 2),
            'impact_loss_pct' => $impactLoss,
        ];
    }

    private function canEditAlignment(object $actor, object $parentPlan, int $departmentId): bool
    {
        if (! $actor->is_active || $actor->system_role === 'md') {
            return false;
        }
        if ($actor->system_role === 'super_admin') {
            return true;
        }
        if (RequirePlanningAccess::canEdit($actor) && RequirePlanningAccess::departmentIds($actor)->contains($departmentId)) {
            return true;
        }
        if ($actor->system_role !== 'member') {
            return false;
        }
        if (WorkReadCache::hasActiveRole((int) $actor->id, $departmentId, 'hof')) {
            return true;
        }
        if ((int) $parentPlan->owner_id === (int) $actor->id) {
            return WorkReadCache::hasActiveRole((int) $actor->id, $departmentId, 'manager')
                || WorkReadCache::reportingEdges()
                    ->where('manager_id', (int) $actor->id)
                    ->where('department_id', $departmentId)
                    ->isNotEmpty();
        }

        return false;
    }

    private function canViewKpi(object $actor, object $plan, int $departmentId): bool
    {
        if (! $actor->is_active) {
            return false;
        }
        if (in_array($actor->system_role, ['super_admin', 'md'], true)) {
            return true;
        }
        if (RequirePlanningAccess::canEdit($actor) && RequirePlanningAccess::departmentIds($actor)->contains($departmentId)) {
            return true;
        }
        if ((int) $plan->owner_id === (int) $actor->id) {
            return true;
        }
        if (WorkReadCache::hasActiveRole((int) $actor->id, $departmentId, 'hof')) {
            return true;
        }

        // Check if plan owner reports up to actor in this department
        return in_array((int) $plan->owner_id, $this->subordinateUserIds((int) $actor->id, $departmentId), true);
    }

    private function subordinateUserIds(int $managerId, int $departmentId): array
    {
        return WorkReadCache::remember('align:subordinates:'.$managerId.':'.$departmentId, function () use ($managerId, $departmentId): array {
            $memberships = WorkReadCache::allMemberships();
            if (WorkReadCache::hasActiveRole($managerId, $departmentId, 'hof')) {
                return $memberships
                    ->filter(fn ($m) => (int) $m->department_id === $departmentId
                        && (bool) $m->user_active
                        && (bool) $m->dept_active
                        && $m->system_role === 'member'
                        && in_array($m->responsibility, ['hof', 'manager', 'employee'], true)
                        && (int) $m->user_id !== $managerId)
                    ->pluck('user_id')
                    ->map(fn ($id) => (int) $id)
                    ->unique()
                    ->values()
                    ->all();
            }

            $edges = WorkReadCache::reportingEdges()->where('department_id', $departmentId);
            $queue = [$managerId];
            $visited = [$managerId => true];
            $result = [];
            while ($queue !== []) {
                $current = array_shift($queue);
                foreach ($edges->where('manager_id', $current) as $edge) {
                    $uid = (int) $edge->user_id;
                    if (! isset($visited[$uid]) && WorkReadCache::isActiveMember($uid, $departmentId)) {
                        $visited[$uid] = true;
                        $result[] = $uid;
                        $queue[] = $uid;
                    }
                }
            }

            return $result;
        });
    }

    private function wouldCreateCycle(int $year, int $parentPlanId, string $parentKpiCode, array $proposedChildKeys): bool
    {
        $parentKey = $parentPlanId.':'.$parentKpiCode;
        $adj = [];
        $edges = request()->isMethod('GET')
            ? WorkReadCache::allKpiAlignments()->where('year', $year)
            : DB::table('kpi_alignments')->where('year', $year)->get(['parent_plan_id', 'parent_kpi_code', 'child_plan_id', 'child_kpi_code']);
        foreach ($edges as $edge) {
            $pKey = ((int) $edge->parent_plan_id).':'.$edge->parent_kpi_code;
            if ($pKey === $parentKey) {
                continue;
            }
            $adj[$pKey][] = ((int) $edge->child_plan_id).':'.$edge->child_kpi_code;
        }
        $adj[$parentKey] = $proposedChildKeys;

        $queue = $proposedChildKeys;
        $visited = [];
        while ($queue !== []) {
            $current = array_shift($queue);
            if ($current === $parentKey) {
                return true;
            }
            if (isset($visited[$current])) {
                continue;
            }
            $visited[$current] = true;
            foreach ($adj[$current] ?? [] as $next) {
                $queue[] = $next;
            }
        }

        return false;
    }

    private function planKpis(object $plan): array
    {
        $activities = app(HofWorkController::class)->activities($plan);
        $kpis = [];
        foreach ($activities as $act) {
            $code = (string) $act['kpi_code'];
            if (! isset($kpis[$code])) {
                $kpis[$code] = [
                    'plan_id' => (int) $plan->id,
                    'department_id' => (int) $act['department_id'],
                    'kpa_code' => (string) $act['kpa_code'],
                    'kpa_title' => (string) $act['kpa_title'],
                    'kpa_category' => $act['kpa_category'] ?? 'General',
                    'kpi_code' => $code,
                    'kpi_title' => (string) $act['kpi_title'],
                    'personal_weight' => round((float) $act['kpa_weight'] * (float) $act['kpi_weight'], 8),
                ];
            }
        }

        return array_values($kpis);
    }

    private function kpiMetadata(object $plan, string $kpiCode): ?array
    {
        foreach ($this->planKpis($plan) as $kpi) {
            if ($kpi['kpi_code'] === $kpiCode) {
                return $kpi;
            }
        }

        return null;
    }
}
