<?php

namespace App\Http\Controllers;

use App\Http\Middleware\RequirePlanningAccess;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

class ScorecardController extends Controller
{
    public function show(Request $request, int $owner, int $year): JsonResponse
    {
        abort_unless($year >= 2000 && $year <= 2100, 422, 'Choose a valid performance year.');
        $person = DB::table('users')->where('id', $owner)->where('is_active', true)->where('system_role', 'member')->first();
        abort_unless($person, 404, 'Active team member not found.');

        $this->authorize($request, $owner);

        $memberships = DB::table('department_memberships as m')
            ->join('departments as d', 'd.id', '=', 'm.department_id')
            ->where('m.user_id', $owner)
            ->where('d.is_active', true)
            ->orderBy('d.name')
            ->get([
                'm.department_id', 'm.responsibility', 'm.responsibility_title',
                'd.name as department_name', 'd.code as department_code',
            ]);

        $rawEntries = $this->collectEntries($owner, $year);
        $planMeta = $this->loadPlanMetadata($rawEntries->pluck('plan_id')->unique()->filter()->values()->all());
        $deptNames = DB::table('departments')->pluck('name', 'id');

        $totalWeight = (float) $rawEntries->sum('contribution_weight');

        // Build hierarchical KPA -> KPI -> Activities structure
        $kpaGroups = [];
        foreach ($rawEntries as $entry) {
            $meta = $planMeta[$entry['plan_id']] ?? ['kpas' => [], 'kpis' => []];
            $kpaMeta = $meta['kpas'][$entry['kpa_code']] ?? [];
            $kpiMeta = $meta['kpis'][$entry['kpi_code']] ?? [];

            $category = trim((string) ($kpaMeta['category'] ?? '')) ?: 'General';
            $kpaKey = $entry['plan_id'].':'.$entry['kpa_code'];
            $kpiKey = $entry['plan_id'].':'.$entry['kpi_code'];

            if (! isset($kpaGroups[$kpaKey])) {
                $kpaGroups[$kpaKey] = [
                    'key' => $kpaKey,
                    'plan_id' => $entry['plan_id'],
                    'plan_code' => $entry['plan_code'],
                    'department_id' => $entry['department_id'],
                    'department_name' => (string) ($deptNames[$entry['department_id']] ?? 'Department'),
                    'balance_scorecard' => $category,
                    'kpa_code' => $entry['kpa_code'],
                    'kpa_title' => $entry['kpa_title'],
                    'plan_order' => $kpaMeta['order'] ?? PHP_INT_MAX,
                    'seen_order' => count($kpaGroups),
                    'source_kind' => $entry['source_kind'],
                    'raw_weight' => 0.0,
                    'kpis' => [],
                ];
            }

            if (! isset($kpaGroups[$kpaKey]['kpis'][$kpiKey])) {
                $kpaGroups[$kpaKey]['kpis'][$kpiKey] = [
                    'key' => $kpiKey,
                    'kpi_code' => $entry['kpi_code'],
                    'kpi_title' => $entry['kpi_title'],
                    'plan_order' => $kpiMeta['order'] ?? PHP_INT_MAX,
                    'seen_order' => count($kpaGroups[$kpaKey]['kpis']),
                    'target_value' => $entry['target_value'] ?? ($kpiMeta['target_value'] ?? null),
                    'target_unit' => $entry['target_unit'] ?? ($kpiMeta['target_unit'] ?? null),
                    'frequency' => $entry['frequency'] ?? ($kpiMeta['frequency'] ?? null),
                    'direction' => $entry['direction'] ?? ($kpiMeta['direction'] ?? null),
                    'source_document' => $entry['source_document'] ?? ($kpiMeta['source_document'] ?? null),
                    'raw_weight' => 0.0,
                    'confirmed_weighted' => 0.0,
                    'reported_weighted' => 0.0,
                    'activities' => [],
                ];
            }

            $w = (float) $entry['contribution_weight'];
            $confirmed = (float) $entry['confirmed_progress'];
            $reported = (float) $entry['reported_progress'];

            $kpaGroups[$kpaKey]['raw_weight'] += $w;
            $kpaGroups[$kpaKey]['kpis'][$kpiKey]['raw_weight'] += $w;
            $kpaGroups[$kpaKey]['kpis'][$kpiKey]['confirmed_weighted'] += $w * $confirmed;
            $kpaGroups[$kpaKey]['kpis'][$kpiKey]['reported_weighted'] += $w * $reported;
            if (($entry['activity_code'] ?? '') !== '') {
                $kpaGroups[$kpaKey]['kpis'][$kpiKey]['activities'][] = [
                    'id' => $entry['item_key'],
                    'code' => $entry['activity_code'],
                    'title' => $entry['title'],
                    'activity_title' => $entry['activity_title'],
                    'is_task' => (bool) $entry['is_task'],
                    'raw_weight' => $w,
                    'confirmed_progress' => round($confirmed, 2),
                    'reported_progress' => round($reported, 2),
                    'status' => $entry['status'],
                    'due_date' => $entry['due_date'],
                    'execution_mode' => $entry['execution_mode'] ?? 'delivery',
                    'sla_hours' => $entry['sla_hours'] ?? null,
                    'work_points' => $entry['work_points'],
                    'children' => $entry['children'] ?? [],
                ];
            }
        }

        // Normalize weights to 100% and build flat/grouped scorecard rows
        $refCounter = 1;
        $rows = [];
        $totalActivities = 0;
        $totalTasks = 0;
        $approvedItems = 0;
        $overallConfirmed = 0.0;
        $overallReported = 0.0;

        // Sort KPA groups by Balance Scorecard category so matching categories group cleanly
        $categoryOrder = [
            'finance' => 1, 'financial' => 1,
            'customer' => 2, 'stakeholder' => 2, 'customers' => 2,
            'internal processes' => 3, 'internal process' => 3, 'internal business processes' => 3, 'operations' => 3,
            'learning and growth' => 4, 'learning & growth' => 4, 'people' => 4,
        ];
        uasort($kpaGroups, function (array $a, array $b) use ($categoryOrder): int {
            $oa = $categoryOrder[strtolower($a['balance_scorecard'])] ?? 50;
            $ob = $categoryOrder[strtolower($b['balance_scorecard'])] ?? 50;
            if ($oa !== $ob) {
                return $oa <=> $ob;
            }
            if ($a['balance_scorecard'] !== $b['balance_scorecard']) {
                return strcmp($a['balance_scorecard'], $b['balance_scorecard']);
            }
            if ($a['plan_order'] !== $b['plan_order']) {
                return $a['plan_order'] <=> $b['plan_order'];
            }
            if ($a['seen_order'] !== $b['seen_order']) {
                return $a['seen_order'] <=> $b['seen_order'];
            }

            return strcmp($a['kpa_code'], $b['kpa_code']);
        });

        $alignmentCtrl = app(KpiAlignmentController::class);
        foreach ($kpaGroups as $kpa) {
            uasort($kpa['kpis'], function (array $a, array $b): int {
                if ($a['plan_order'] !== $b['plan_order']) {
                    return $a['plan_order'] <=> $b['plan_order'];
                }
                if ($a['seen_order'] !== $b['seen_order']) {
                    return $a['seen_order'] <=> $b['seen_order'];
                }

                return strcmp($a['kpi_code'], $b['kpi_code']);
            });
            $kpaWeightPct = $totalWeight > 0 ? round(($kpa['raw_weight'] / $totalWeight) * 100, 2) : 0.0;
            $kpaConfirmedWeighted = 0.0;
            $kpiComputed = [];
            foreach ($kpa['kpis'] as $kpi) {
                $kpiRaw = $kpi['raw_weight'];
                $hasAlign = $kpa['source_kind'] === 'Annual Plan'
                    && $alignmentCtrl->hasAlignments((int) $kpa['plan_id'], (string) $kpi['kpi_code']);
                $kpiConfirmedPct = $hasAlign
                    ? round($alignmentCtrl->effectiveKpiProgress((int) $kpa['plan_id'], (string) $kpi['kpi_code'], 'confirmed_progress'), 2)
                    : ($kpiRaw > 0 ? round($kpi['confirmed_weighted'] / $kpiRaw, 2) : 0.0);
                $kpiReportedPct = $hasAlign
                    ? round($alignmentCtrl->effectiveKpiProgress((int) $kpa['plan_id'], (string) $kpi['kpi_code'], 'reported_progress'), 2)
                    : ($kpiRaw > 0 ? round($kpi['reported_weighted'] / $kpiRaw, 2) : 0.0);
                $kpiConfirmedW = $hasAlign ? ($kpiRaw * $kpiConfirmedPct) : $kpi['confirmed_weighted'];
                $kpiReportedW = $hasAlign ? ($kpiRaw * $kpiReportedPct) : $kpi['reported_weighted'];
                $kpaConfirmedWeighted += $kpiConfirmedW;
                $kpiComputed[] = [$kpi, $kpiConfirmedPct, $kpiReportedPct, $kpiConfirmedW, $kpiReportedW, $hasAlign];
            }
            $kpaConfirmedPct = $kpa['raw_weight'] > 0 ? round($kpaConfirmedWeighted / $kpa['raw_weight'], 2) : 0.0;
            foreach ($kpiComputed as [$kpi, $kpiConfirmedPct, $kpiReportedPct, $kpiConfirmedW, $kpiReportedW, $hasAlign]) {
                $kpiRaw = $kpi['raw_weight'];
                $kpiWeightPct = $totalWeight > 0 ? round(($kpiRaw / $totalWeight) * 100, 2) : 0.0;
                $kpiWithinKpaPct = $kpa['raw_weight'] > 0 ? round(($kpiRaw / $kpa['raw_weight']) * 100, 2) : 0.0;
                $kpiAchievedContribution = $totalWeight > 0 ? round(($kpiConfirmedW / $totalWeight), 2) : 0.0;
                $kpiReportedContribution = $totalWeight > 0 ? round(($kpiReportedW / $totalWeight), 2) : 0.0;
                $alignedCount = $hasAlign
                    ? (WorkReadCache::kpiAlignmentsByParent()->get(((int) $kpa['plan_id']).':'.$kpi['kpi_code'])?->count() ?? 0)
                    : 0;
                $alignedTo = $kpa['source_kind'] === 'Annual Plan'
                    ? $alignmentCtrl->parentAlignmentsForChild((int) $kpa['plan_id'], (string) $kpi['kpi_code'])
                    : [];

                $overallConfirmed += $kpiAchievedContribution;
                $overallReported += $kpiReportedContribution;

                $activities = [];
                foreach ($kpi['activities'] as $act) {
                    $withinKpiPct = $kpiRaw > 0 ? round(($act['raw_weight'] / $kpiRaw) * 100, 2) : 0.0;
                    $overallPct = $totalWeight > 0 ? round(($act['raw_weight'] / $totalWeight) * 100, 2) : 0.0;
                    if ($act['is_task']) {
                        $totalTasks++;
                    } else {
                        $totalActivities++;
                    }
                    if ($act['confirmed_progress'] >= 100) {
                        $approvedItems++;
                    }

                    $activities[] = [
                        'id' => $act['id'],
                        'code' => $act['code'],
                        'title' => $act['title'],
                        'activity_title' => $act['activity_title'],
                        'is_task' => $act['is_task'],
                        'within_kpi_pct' => $withinKpiPct,
                        'overall_pct' => $overallPct,
                        'confirmed_progress' => $act['confirmed_progress'],
                        'reported_progress' => $act['reported_progress'],
                        'status' => $act['status'],
                        'due_date' => $act['due_date'],
                        'execution_mode' => $act['execution_mode'] ?? 'delivery',
                        'sla_hours' => $act['sla_hours'] ?? null,
                        'work_points' => $act['work_points'],
                        'children' => $act['children'],
                    ];
                }

                $rows[] = [
                    'ref' => $refCounter++,
                    'plan_id' => $kpa['plan_id'],
                    'balance_scorecard' => $kpa['balance_scorecard'],
                    'department_id' => $kpa['department_id'],
                    'department_name' => $kpa['department_name'],
                    'plan_code' => $kpa['plan_code'],
                    'source_kind' => $kpa['source_kind'],
                    'kpa_code' => $kpa['kpa_code'],
                    'kpa_title' => $kpa['kpa_title'],
                    'kpa_weight_pct' => $kpaWeightPct,
                    'kpa_confirmed_pct' => $kpaConfirmedPct,
                    'kpi_code' => $kpi['kpi_code'],
                    'kpi_title' => $kpi['kpi_title'],
                    'kpi_weight_pct' => $kpiWeightPct,
                    'kpi_within_kpa_pct' => $kpiWithinKpaPct,
                    'target_value' => $kpi['target_value'],
                    'target_unit' => $kpi['target_unit'],
                    'frequency' => $kpi['frequency'],
                    'direction' => $kpi['direction'],
                    'source_document' => $kpi['source_document'],
                    'confirmed_progress' => $kpiConfirmedPct,
                    'reported_progress' => $kpiReportedPct,
                    'achieved_contribution_pct' => $kpiAchievedContribution,
                    'aligned_children_count' => $alignedCount,
                    'aligned_to' => $alignedTo,
                    'activities' => $activities,
                ];
            }
        }

        $liveScore = app(PersonalAllocationController::class)->liveScore($owner, $year);
        $activeDepartmentIds = $rawEntries->pluck('department_id')->unique()->filter()->values()->all();
        if ($activeDepartmentIds === []) {
            $activeDepartmentIds = $memberships->pluck('department_id')->map(fn ($id) => (int) $id)->all();
        }
        $primaryMembership = $memberships->first(fn ($m) => in_array((int) $m->department_id, $activeDepartmentIds, true)) ?? $memberships->first();
        $signatories = $this->buildSignatories($person, $primaryMembership, $activeDepartmentIds);
        [$extraWork, $extraWorkSummary] = $this->collectExtraWork($owner, $year);

        return response()->json([
            'year' => $year,
            'generated_at' => now('Asia/Colombo')->format('Y-m-d H:i'),
            'period_label' => now('Asia/Colombo')->format('M-y'),
            'person' => [
                'id' => (int) $person->id,
                'name' => $person->name,
                'employee_number' => $person->employee_number,
                'designation' => $person->designation,
                'grade' => $person->grade,
                'personnel_area' => $person->personnel_area,
                'department_name' => $primaryMembership?->department_name ?? 'Organization',
                'department_code' => $primaryMembership?->department_code ?? '',
                'responsibility' => $primaryMembership?->responsibility ?? 'employee',
                'responsibility_title' => $primaryMembership?->responsibility_title ?: $person->designation,
                'departments' => $memberships->pluck('department_name')->unique()->values()->all(),
            ],
            'summary' => [
                'total_kpas' => count($kpaGroups),
                'total_kpis' => count($rows),
                'total_activities' => $totalActivities,
                'total_tasks' => $totalTasks,
                'total_items' => $totalActivities + $totalTasks,
                'approved_items' => $approvedItems,
                'total_weight_pct' => $totalWeight > 0 ? 100.0 : 0.0,
                'overall_confirmed_pct' => $liveScore['current'] ? round((float) $liveScore['confirmed_completion'], 2) : round($overallConfirmed, 2),
                'overall_reported_pct' => round($overallReported, 2),
                'timeliness' => $liveScore['timeliness'] ?? null,
            ],
            'rows' => $rows,
            'extra_work' => $extraWork,
            'extra_work_summary' => $extraWorkSummary,
            'signatories' => $signatories,
            'appraisal' => PerformanceAppraisalController::forOwnerYear($owner, $year),
        ]);
    }

    /** @return array{0: list<array<string, mixed>>, 1: array<string, mixed>} */
    private function collectExtraWork(int $owner, int $year): array
    {
        $directAssignments = DB::table('extra_work_assignments as e')
            ->join('users as u', 'u.id', '=', 'e.owner_id')
            ->join('departments as d', 'd.id', '=', 'e.department_id')
            ->where('e.assignee_id', $owner)
            ->where('e.year', $year)
            ->orderBy('e.due_date')
            ->orderBy('e.id')
            ->get([
                'e.id', 'e.title', 'e.instructions', 'e.priority', 'e.weight',
                'e.due_date', 'e.reported_progress', 'e.confirmed_progress',
                'u.name as assigned_by_name', 'u.employee_number as assigned_by_epf',
                'd.name as department_name',
            ]);

        $directIds = $directAssignments->pluck('id')->map(fn ($id) => (int) $id)->all();
        $directTasksByAsgn = $directIds !== []
            ? DB::table('extra_work_tasks')->whereIn('assignment_id', $directIds)->where('is_active', true)->get()->groupBy('assignment_id')
            : collect();

        $delegatedTasks = DB::table('extra_work_tasks as t')
            ->join('extra_work_assignments as e', 'e.id', '=', 't.assignment_id')
            ->join('users as m', 'm.id', '=', 't.manager_id')
            ->join('departments as d', 'd.id', '=', 'e.department_id')
            ->where('t.assignee_id', $owner)
            ->where('t.is_active', true)
            ->where('e.year', $year)
            ->where('e.assignee_id', '!=', $owner)
            ->orderBy('t.due_date')
            ->orderBy('t.id')
            ->get([
                't.id as task_id', 't.assignment_id', 't.title', 't.instructions', 't.weight as task_weight',
                't.due_date', 't.status', 't.reported_progress', 't.confirmed_progress',
                'e.title as parent_title', 'e.weight as assignment_weight', 'e.priority',
                'm.name as assigned_by_name', 'm.employee_number as assigned_by_epf',
                'd.name as department_name',
            ]);

        $items = [];
        $ref = 1;

        foreach ($directAssignments as $assignment) {
            $tasks = $directTasksByAsgn->get($assignment->id) ?? collect();
            $confirmed = round((float) $assignment->confirmed_progress, 2);
            $reported = round((float) $assignment->reported_progress, 2);
            $weight = round((float) $assignment->weight, 2);

            if ($confirmed >= 100.0) {
                $status = 'approved';
            } elseif ($tasks->contains('status', 'submitted')) {
                $status = 'submitted';
            } elseif ($tasks->contains('status', 'needs_changes')) {
                $status = 'needs_changes';
            } elseif ($reported > 0 || $confirmed > 0 || $tasks->contains('status', 'in_progress')) {
                $status = 'in_progress';
            } else {
                $status = 'assigned';
            }

            $items[] = [
                'ref' => 'EW-'.$ref++,
                'id' => 'extra-'.$assignment->id,
                'title' => $assignment->title,
                'instructions' => $assignment->instructions,
                'priority' => $assignment->priority,
                'assigned_by_name' => $assignment->assigned_by_name,
                'assigned_by_epf' => $assignment->assigned_by_epf,
                'department_name' => $assignment->department_name,
                'due_date' => $assignment->due_date,
                'weight' => $weight,
                'confirmed_progress' => $confirmed,
                'reported_progress' => $reported,
                'earned_bonus' => round(($weight * $confirmed) / 100, 2),
                'status' => $status,
            ];
        }

        foreach ($delegatedTasks as $task) {
            $confirmed = round((float) $task->confirmed_progress, 2);
            $reported = round((float) $task->reported_progress, 2);
            $weight = round((float) $task->assignment_weight * (float) $task->task_weight, 2);

            $items[] = [
                'ref' => 'EW-'.$ref++,
                'id' => 'extra-task-'.$task->task_id,
                'title' => $task->title,
                'instructions' => $task->instructions ?: ('From: '.$task->parent_title),
                'priority' => $task->priority,
                'assigned_by_name' => $task->assigned_by_name,
                'assigned_by_epf' => $task->assigned_by_epf,
                'department_name' => $task->department_name,
                'due_date' => $task->due_date,
                'weight' => $weight,
                'confirmed_progress' => $confirmed,
                'reported_progress' => $reported,
                'earned_bonus' => round(($weight * $confirmed) / 100, 2),
                'status' => $confirmed >= 100.0 ? 'approved' : ($task->status ?: 'assigned'),
            ];
        }

        $totalWeight = round(array_sum(array_column($items, 'weight')), 2);
        $earnedBonus = round(array_sum(array_column($items, 'earned_bonus')), 2);
        $weightedSum = array_sum(array_map(fn ($item) => $item['weight'] * $item['confirmed_progress'], $items));
        $weightedCompletion = $totalWeight > 0 ? round($weightedSum / $totalWeight, 2) : 0.0;

        return [$items, [
            'total_items' => count($items),
            'approved_items' => count(array_filter($items, fn ($item) => $item['confirmed_progress'] >= 100.0)),
            'total_weight' => $totalWeight,
            'earned_bonus' => $earnedBonus,
            'weighted_completion_pct' => $weightedCompletion,
        ]];
    }

    private function authorize(Request $request, int $owner): void
    {
        $actor = $request->user();
        abort_unless($actor && $actor->is_active, 403);

        if ((int) $actor->id === $owner) {
            return;
        }
        if (in_array($actor->system_role, ['super_admin', 'md'], true)) {
            return;
        }
        if (RequirePlanningAccess::canEdit($actor)) {
            $editorDepts = RequirePlanningAccess::departmentIds($actor);
            $allowed = DB::table('department_memberships')
                ->where('user_id', $owner)
                ->whereIn('department_id', $editorDepts)
                ->exists();
            abort_unless($allowed, 403, 'This person is outside your department planning scope.');

            return;
        }

        // Member: allow if actor is an active HOF of any shared department, or owner reports up to actor
        $actorHofDepts = DB::table('department_memberships as m')
            ->join('departments as d', 'd.id', '=', 'm.department_id')
            ->where('m.user_id', $actor->id)
            ->where('m.responsibility', 'hof')
            ->where('d.is_active', true)
            ->pluck('m.department_id')
            ->map(fn ($id) => (int) $id)
            ->all();

        if ($actorHofDepts !== []) {
            $inHofDept = DB::table('department_memberships')
                ->where('user_id', $owner)
                ->whereIn('department_id', $actorHofDepts)
                ->exists();
            if ($inHofDept) {
                return;
            }
        }

        // Check reporting tree upward from $owner to see if $actor is a direct or indirect manager
        $edges = WorkReadCache::reportingEdges();
        $queue = [$owner];
        $visited = [$owner => true];
        while ($queue !== []) {
            $current = array_shift($queue);
            foreach ($edges->where('user_id', $current) as $edge) {
                $managerId = (int) $edge->manager_id;
                if ($managerId === (int) $actor->id) {
                    return;
                }
                if (! isset($visited[$managerId])) {
                    $visited[$managerId] = true;
                    $queue[] = $managerId;
                }
            }
        }

        abort(403, 'You are not authorized to view this person’s scorecard.');
    }

    private function collectEntries(int $owner, int $year): Collection
    {
        $entries = collect();
        $coveredKpis = [];
        $delivery = app(DeliveryController::class);
        $workChange = app(WorkChangeController::class);

        // 1. Delegated KPIs (HOF->Manager or Manager->Manager handoffs)
        $delegatedKpis = collect(app(KpiAssignmentController::class)->forRecipient($owner))->where('year', $year);
        foreach ($delegatedKpis as $kpi) {
            if ((int) ($kpi['delegation']->owner_id ?? 0) === $owner) {
                continue;
            }
            $coveredKpis[] = $kpi['plan_id'].':'.$kpi['kpi_code'];
            $kpiActivities = $kpi['activities'] ?? [];
            foreach ($kpiActivities as $act) {
                $assignment = $act['assignment'] ?? null;
                $valid = (bool) ($kpi['valid'] ?? true) && ! ($act['source_changed'] ?? false) && ($act['assignee_eligible'] ?? true);
                $confirmed = $valid && $assignment ? (float) ($assignment->confirmed_progress ?? 0) : 0.0;
                $reported = $valid && $assignment ? (float) ($assignment->reported_progress ?? 0) : 0.0;
                $children = $assignment ? $this->childTasksForAssignment((int) $assignment->id, (int) ($assignment->delivery_generation ?? 1)) : [];
                $entries->push([
                    'item_key' => 'kpi:'.$kpi['plan_id'].':'.$act['activity_code'],
                    'plan_id' => (int) $kpi['plan_id'],
                    'plan_code' => (string) ($act['plan_code'] ?? $kpi['plan_code'] ?? ''),
                    'department_id' => (int) $kpi['department_id'],
                    'source_kind' => 'Delegated KPI',
                    'kpa_code' => (string) $kpi['kpa_code'],
                    'kpa_title' => (string) $kpi['kpa_title'],
                    'kpi_code' => (string) $kpi['kpi_code'],
                    'kpi_title' => (string) $kpi['kpi_title'],
                    'activity_code' => (string) $act['activity_code'],
                    'title' => (string) $act['activity'],
                    'activity_title' => (string) $act['activity'],
                    'is_task' => false,
                    'target_value' => $kpi['target_value'] ?? null,
                    'target_unit' => $kpi['target_unit'] ?? null,
                    'frequency' => $kpi['frequency'] ?? null,
                    'direction' => $kpi['direction'] ?? null,
                    'source_document' => $kpi['source_document'] ?? null,
                    'contribution_weight' => (float) ($act['personal_weight'] ?? ($kpi['personal_weight'] * ($act['activity_weight'] ?? 0))),
                    'confirmed_progress' => $confirmed,
                    'reported_progress' => $reported,
                    'status' => $confirmed >= 100 ? 'approved' : ($reported > 0 ? 'in_progress' : 'assigned'),
                    'due_date' => $assignment?->due_date ?: ($act['due_date'] ?? null),
                    'execution_mode' => $act['execution_mode'] ?? 'delivery',
                    'sla_hours' => $act['sla_hours'] ?? null,
                    'work_points' => null,
                    'children' => $children,
                ]);
            }
        }

        // 2. Manager-assigned individual activities (including shared co-owned activities)
        $coManagerAsgnIds = DB::table('assignment_co_owners')
            ->where('user_id', $owner)->where('scope', 'assignment')->where('recipient_role', 'manager')
            ->pluck('work_assignment_id')->all();
        $managerAssignments = DB::table('work_assignments')
            ->where(fn ($query) => $query->where(fn ($q) => $q->where('assignee_id', $owner)->where('recipient_role', 'manager'))
                ->when($coManagerAsgnIds !== [], fn ($q) => $q->orWhereIn('id', $coManagerAsgnIds)))
            ->get();
        foreach ($managerAssignments as $assignment) {
            $context = $delivery->context($assignment);
            $row = $context['activity'];
            if (! $row || (int) $row['year'] !== $year || in_array($row['plan_id'].':'.$row['kpi_code'], $coveredKpis, true)) {
                continue;
            }
            $valid = (bool) $context['valid'];
            $confirmed = $valid ? (float) $assignment->confirmed_progress : 0.0;
            $reported = $valid ? (float) $assignment->reported_progress : 0.0;
            $entries->push([
                'item_key' => 'assignment:'.$assignment->id.':'.$assignment->delivery_generation,
                'plan_id' => (int) $row['plan_id'],
                'plan_code' => (string) $row['plan_code'],
                'department_id' => (int) $row['department_id'],
                'source_kind' => 'Assigned Activity',
                'kpa_code' => (string) $row['kpa_code'],
                'kpa_title' => (string) $row['kpa_title'],
                'kpi_code' => (string) $row['kpi_code'],
                'kpi_title' => (string) $row['kpi_title'],
                'activity_code' => (string) $row['activity_code'],
                'title' => (string) $row['activity'],
                'activity_title' => (string) $row['activity'],
                'is_task' => false,
                'target_value' => $row['target_value'] ?? null,
                'target_unit' => $row['target_unit'] ?? null,
                'frequency' => $row['frequency'] ?? null,
                'direction' => $row['direction'] ?? null,
                'source_document' => $row['source_document'] ?? null,
                'contribution_weight' => (float) $row['personal_weight'],
                'confirmed_progress' => $confirmed,
                'reported_progress' => $reported,
                'status' => $confirmed >= 100 ? 'approved' : ($reported > 0 ? 'in_progress' : 'assigned'),
                'due_date' => $assignment->due_date ?: ($row['due_date'] ?? null),
                'execution_mode' => $row['execution_mode'] ?? 'delivery',
                'sla_hours' => $row['sla_hours'] ?? null,
                'work_points' => null,
                'children' => $this->childTasksForAssignment((int) $assignment->id, (int) $assignment->delivery_generation),
            ]);
        }

        // 3. Employee / Direct / Sub-manager Delivery Tasks (including shared co-owned tasks)
        $coTaskIds = DB::table('assignment_co_owners')->where('user_id', $owner)->whereNotNull('task_id')->pluck('task_id')->all();
        $ownerTasks = DB::table('delivery_tasks')->where('is_active', true)
            ->where(fn ($query) => $query->where('assignee_id', $owner)->when($coTaskIds !== [], fn ($q) => $q->orWhereIn('id', $coTaskIds)))
            ->orderBy('id')->get();
        $ownerTaskAssignments = $ownerTasks->isEmpty() ? collect() : DB::table('work_assignments')
            ->whereIn('id', $ownerTasks->pluck('assignment_id')->unique()->all())->get()->keyBy('id');
        foreach ($ownerTasks as $task) {
            $assignment = $ownerTaskAssignments->get($task->assignment_id);
            if (! $assignment || (int) $task->generation !== (int) $assignment->delivery_generation || (int) $assignment->owner_id === $owner || (((int) $assignment->assignee_id === $owner && $assignment->recipient_role === 'manager') || in_array((int) $assignment->id, $coManagerAsgnIds, true))) {
                continue;
            }
            $context = $delivery->context($assignment);
            $row = $context['activity'];
            if (! $row || (int) $row['year'] !== $year || in_array($row['plan_id'].':'.$row['kpi_code'], $coveredKpis, true)) {
                continue;
            }
            $contribution = (float) $task->weight;
            $ancestor = $task;
            $duplicate = false;
            while ($ancestor->parent_task_id !== null) {
                $previousId = (int) $ancestor->id;
                $ancestor = DB::table('delivery_tasks')->find($ancestor->parent_task_id);
                if (! $ancestor || (int) $ancestor->id >= $previousId) {
                    $duplicate = true;
                    break;
                }
                if ((int) $ancestor->assignee_id === $owner) {
                    $duplicate = true;
                }
                $contribution *= (float) $ancestor->weight;
            }
            if ($duplicate) {
                continue;
            }
            $valid = $context['valid'] && $delivery->taskEligible($task, $assignment);
            $confirmed = $valid ? (float) $workChange->effectiveProgress($task) : 0.0;
            $reported = $valid ? (float) $workChange->effectiveProgress($task, 'reported_progress') : 0.0;
            $children = $this->childTasksForParentTask((int) $assignment->id, (int) $assignment->delivery_generation, (int) $task->id);

            $entries->push([
                'item_key' => 'task:'.$task->id.':'.$assignment->delivery_generation,
                'plan_id' => (int) $row['plan_id'],
                'plan_code' => (string) $row['plan_code'],
                'department_id' => (int) $row['department_id'],
                'source_kind' => $assignment->recipient_role === 'employee' ? 'Direct HOF Work' : 'Assigned Task',
                'kpa_code' => (string) $row['kpa_code'],
                'kpa_title' => (string) $row['kpa_title'],
                'kpi_code' => (string) $row['kpi_code'],
                'kpi_title' => (string) $row['kpi_title'],
                'activity_code' => (string) $row['activity_code'],
                'title' => (string) $task->title,
                'activity_title' => (string) $row['activity'],
                'is_task' => true,
                'target_value' => $row['target_value'] ?? null,
                'target_unit' => $row['target_unit'] ?? null,
                'frequency' => $row['frequency'] ?? null,
                'direction' => $row['direction'] ?? null,
                'source_document' => $row['source_document'] ?? null,
                'contribution_weight' => (float) $row['personal_weight'] * $contribution,
                'confirmed_progress' => $confirmed,
                'reported_progress' => $reported,
                'status' => $workChange->displayStatus($task),
                'due_date' => $task->due_date ?: ($assignment->due_date ?: ($row['due_date'] ?? null)),
                'execution_mode' => $row['execution_mode'] ?? 'delivery',
                'sla_hours' => $row['sla_hours'] ?? null,
                'work_points' => $task->work_points !== null ? (float) $task->work_points : null,
                'children' => $children,
            ]);
        }

        // 4. Published Personal / HOF Plans owned by $owner
        foreach (DB::table('performance_plans')->where('owner_id', $owner)->where('year', $year)->whereNotNull('published_revision')->get() as $plan) {
            $rows = app(KpiAssignmentController::class)->rowsForPlan($plan);
            foreach ($rows as $row) {
                $assignment = $row['assignment'] ?? null;
                $valid = ! ($row['source_changed'] ?? false) && ($row['assignee_eligible'] ?? true);
                $confirmed = $valid && $assignment ? (float) ($assignment->confirmed_progress ?? 0) : 0.0;
                $reported = $valid && $assignment ? (float) ($assignment->reported_progress ?? 0) : 0.0;
                $children = $assignment ? $this->childTasksForAssignment((int) $assignment->id, (int) ($assignment->delivery_generation ?? 1)) : [];
                $entries->push([
                    'item_key' => 'plan:'.$plan->id.':'.$row['activity_code'],
                    'plan_id' => (int) $plan->id,
                    'plan_code' => (string) $plan->code,
                    'department_id' => (int) $row['department_id'],
                    'source_kind' => 'Annual Plan',
                    'kpa_code' => (string) $row['kpa_code'],
                    'kpa_title' => (string) $row['kpa_title'],
                    'kpi_code' => (string) $row['kpi_code'],
                    'kpi_title' => (string) $row['kpi_title'],
                    'activity_code' => (string) $row['activity_code'],
                    'title' => (string) $row['activity'],
                    'activity_title' => (string) $row['activity'],
                    'is_task' => false,
                    'target_value' => $row['target_value'] ?? null,
                    'target_unit' => $row['target_unit'] ?? null,
                    'frequency' => $row['frequency'] ?? null,
                    'direction' => $row['direction'] ?? null,
                    'source_document' => $row['source_document'] ?? null,
                    'contribution_weight' => (float) $row['personal_weight'],
                    'confirmed_progress' => $confirmed,
                    'reported_progress' => $reported,
                    'status' => ! $assignment ? 'unassigned' : ($confirmed >= 100 ? 'approved' : ($reported > 0 ? 'in_progress' : 'assigned')),
                    'due_date' => $assignment?->due_date ?: ($row['due_date'] ?? null),
                    'execution_mode' => $row['execution_mode'] ?? 'delivery',
                    'sla_hours' => $row['sla_hours'] ?? null,
                    'work_points' => null,
                    'children' => $children,
                ]);
            }

            // Include published KPIs that have no activities so they still appear on the scorecard
            $snapshot = DB::table('performance_plan_versions')
                ->where('plan_id', $plan->id)
                ->where('version', $plan->published_revision)
                ->value('snapshot');
            $doc = json_decode($snapshot ?? '{}', true);
            foreach ($doc['kpas'] ?? [] as $kpa) {
                $kpaWeight = (float) ($kpa['weight'] ?? 0);
                foreach ($kpa['kpis'] ?? [] as $kpi) {
                    if (! empty($kpi['activities'])) {
                        continue;
                    }
                    $kpiWeight = (float) ($kpi['weight'] ?? 0);
                    $entries->push([
                        'item_key' => 'plan:'.$plan->id.':'.$kpi['code'].':no-act',
                        'plan_id' => (int) $plan->id,
                        'plan_code' => (string) $plan->code,
                        'department_id' => (int) ($kpa['department_id'] ?? 0),
                        'source_kind' => 'Annual Plan',
                        'kpa_code' => (string) $kpa['code'],
                        'kpa_title' => (string) ($kpa['title'] ?? ''),
                        'kpi_code' => (string) $kpi['code'],
                        'kpi_title' => (string) ($kpi['title'] ?? ''),
                        'activity_code' => '',
                        'title' => '',
                        'activity_title' => '',
                        'is_task' => false,
                        'target_value' => $kpi['target_value'] ?? null,
                        'target_unit' => $kpi['target_unit'] ?? null,
                        'frequency' => $kpi['frequency'] ?? null,
                        'direction' => $kpi['direction'] ?? null,
                        'source_document' => $kpi['source_document'] ?? null,
                        'contribution_weight' => $kpaWeight * $kpiWeight,
                        'confirmed_progress' => 0.0,
                        'reported_progress' => 0.0,
                        'status' => 'unassigned',
                        'due_date' => null,
                        'execution_mode' => 'delivery',
                        'sla_hours' => null,
                        'work_points' => null,
                        'children' => [],
                    ]);
                }
            }
        }

        return $entries;
    }

    private function allActiveTasksWithAssignee(): Collection
    {
        return WorkReadCache::remember('scorecard:active-tasks-by-asgn', fn () => DB::table('delivery_tasks as t')
            ->join('users as u', 'u.id', '=', 't.assignee_id')
            ->where('t.is_active', true)
            ->orderBy('t.id')
            ->get(['t.id', 't.assignment_id', 't.generation', 't.parent_task_id', 't.title', 't.weight', 't.work_points', 't.confirmed_progress', 't.reported_progress', 't.status', 'u.name as assignee_name'])
            ->groupBy('assignment_id'));
    }

    private function childTasksForAssignment(int $assignmentId, int $generation): array
    {
        $tasks = ($this->allActiveTasksWithAssignee()->get($assignmentId) ?? collect())
            ->filter(fn ($t) => (int) $t->generation === $generation && $t->parent_task_id === null);

        return $this->formatChildTasks($tasks);
    }

    private function childTasksForParentTask(int $assignmentId, int $generation, int $parentTaskId): array
    {
        $tasks = ($this->allActiveTasksWithAssignee()->get($assignmentId) ?? collect())
            ->filter(fn ($t) => (int) $t->generation === $generation && (int) $t->parent_task_id === $parentTaskId);

        return $this->formatChildTasks($tasks);
    }

    private function formatChildTasks(Collection $tasks): array
    {
        return $tasks->map(fn ($t) => [
            'id' => (int) $t->id,
            'title' => $t->title,
            'assignee_name' => $t->assignee_name,
            'weight_pct' => round((float) $t->weight * 100, 2),
            'work_points' => $t->work_points !== null ? (float) $t->work_points : null,
            'confirmed_progress' => round((float) $t->confirmed_progress, 2),
            'reported_progress' => round((float) $t->reported_progress, 2),
            'status' => $t->status,
        ])->values()->all();
    }

    private function loadPlanMetadata(array $planIds): array
    {
        if ($planIds === []) {
            return [];
        }
        $plans = DB::table('performance_plans')->whereIn('id', $planIds)->get()->keyBy('id');
        $meta = [];
        foreach ($plans as $plan) {
            $snapshot = DB::table('performance_plan_versions')
                ->where('plan_id', $plan->id)
                ->where('version', $plan->published_revision ?? $plan->revision)
                ->value('snapshot');
            $doc = json_decode($snapshot ?? '{}', true);
            $kpas = [];
            $kpis = [];
            foreach ($doc['kpas'] ?? [] as $kpaIdx => $kpa) {
                $kpas[$kpa['code']] = [
                    'category' => $kpa['category'] ?? null,
                    'title' => $kpa['title'] ?? '',
                    'order' => $kpaIdx,
                ];
                foreach ($kpa['kpis'] ?? [] as $kpiIdx => $kpi) {
                    $kpis[$kpi['code']] = [
                        'target_value' => $kpi['target_value'] ?? null,
                        'target_unit' => $kpi['target_unit'] ?? null,
                        'frequency' => $kpi['frequency'] ?? null,
                        'direction' => $kpi['direction'] ?? null,
                        'source_document' => $kpi['source_document'] ?? null,
                        'order' => $kpiIdx,
                    ];
                }
            }
            $meta[(int) $plan->id] = ['kpas' => $kpas, 'kpis' => $kpis];
        }

        return $meta;
    }

    private function buildSignatories(object $person, ?object $primaryMembership, array $departmentIds): array
    {
        $signatories = [];
        $isHof = $primaryMembership?->responsibility === 'hof';

        // 1. Employee / Plan Owner themselves
        $signatories[] = [
            'role_label' => $isHof ? 'Head of Function (Plan Owner)' : 'Prepared / Agreed by',
            'user_id' => (int) $person->id,
            'name' => $person->name,
            'employee_number' => $person->employee_number,
            'designation' => $primaryMembership?->responsibility_title ?: ($person->designation ?: 'Staff Member'),
            'department' => $primaryMembership?->department_name ?? '',
        ];

        // 2. Walk up reporting_relationships in the primary department
        $deptId = $primaryMembership?->department_id ? (int) $primaryMembership->department_id : ($departmentIds[0] ?? null);
        $chain = [];
        $visited = [(int) $person->id => true];

        if ($deptId !== null) {
            $edges = DB::table('reporting_relationships')
                ->where('department_id', $deptId)
                ->get()
                ->groupBy('user_id');

            $membersByUser = DB::table('department_memberships as m')
                ->join('users as u', 'u.id', '=', 'm.user_id')
                ->join('departments as d', 'd.id', '=', 'm.department_id')
                ->where('m.department_id', $deptId)
                ->where('u.is_active', true)
                ->get([
                    'u.id', 'u.name', 'u.employee_number', 'u.designation',
                    'm.responsibility', 'm.responsibility_title', 'd.name as department_name',
                ])
                ->keyBy('id');

            $currentId = (int) $person->id;
            for ($depth = 0; $depth < 6; $depth++) {
                $parentEdges = $edges->get($currentId);
                if (! $parentEdges || $parentEdges->isEmpty()) {
                    break;
                }
                $nextManager = null;
                foreach ($parentEdges as $edge) {
                    $candidateId = (int) $edge->manager_id;
                    if (! isset($visited[$candidateId]) && $membersByUser->has($candidateId)) {
                        $nextManager = $membersByUser->get($candidateId);
                        break;
                    }
                }
                if (! $nextManager) {
                    break;
                }
                $visited[(int) $nextManager->id] = true;
                $chain[] = $nextManager;
                $currentId = (int) $nextManager->id;
            }

            // If employee had no reporting edge yet and is not HOF, include department's HOF as supervisor fallback
            if ($chain === [] && ! $isHof) {
                $deptHof = $membersByUser->first(fn ($m) => $m->responsibility === 'hof' && (int) $m->id !== (int) $person->id);
                if ($deptHof) {
                    $chain[] = $deptHof;
                }
            }
        }

        $chainCount = count($chain);
        foreach ($chain as $idx => $mgr) {
            $isLast = $idx === $chainCount - 1;
            if ($mgr->responsibility === 'hof') {
                $label = 'Approved by (Head of Function)';
            } elseif ($idx === 0) {
                $label = $isLast ? 'Reviewed & Approved by' : 'Reviewed by (Direct Supervisor)';
            } else {
                $label = 'Recommended by';
            }

            $signatories[] = [
                'role_label' => $label,
                'user_id' => (int) $mgr->id,
                'name' => $mgr->name,
                'employee_number' => $mgr->employee_number,
                'designation' => $mgr->responsibility_title ?: ($mgr->designation ?: ucfirst($mgr->responsibility)),
                'department' => $mgr->department_name,
            ];
        }

        // 3. If the subject is an HOF (so no department manager sits above them), append active Managing Director
        if ($isHof) {
            $md = DB::table('users')
                ->where('system_role', 'md')
                ->where('is_active', true)
                ->orderBy('id')
                ->first(['id', 'name', 'employee_number', 'designation']);

            $signatories[] = [
                'role_label' => 'Approved by (Managing Director)',
                'user_id' => $md ? (int) $md->id : null,
                'name' => $md?->name ?? 'Managing Director',
                'employee_number' => '',
                'designation' => $md?->designation ?: 'Managing Director',
                'department' => '',
            ];
        }

        return $signatories;
    }
}
