<?php

namespace App\Http\Controllers;

use App\Http\Middleware\RequirePlanningAccess;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class AnalyticsController extends Controller
{
    public function yoy(Request $request): JsonResponse
    {
        $actor = $request->user();
        abort_unless($actor && $actor->is_active, 403);

        $isOrgWide = in_array($actor->system_role, ['md', 'super_admin'], true);
        $allowedDeptIds = null;

        if (! $isOrgWide) {
            $hofDepts = DB::table('department_memberships as m')
                ->join('departments as d', 'd.id', '=', 'm.department_id')
                ->where('m.user_id', $actor->id)
                ->where('m.responsibility', 'hof')
                ->where('d.is_active', true)
                ->pluck('m.department_id')
                ->map(fn ($id) => (int) $id)
                ->all();

            $editorDepts = RequirePlanningAccess::canEdit($actor)
                ? RequirePlanningAccess::departmentIds($actor)->all()
                : [];

            $allowedDeptIds = array_values(array_unique([...$hofDepts, ...$editorDepts]));
            abort_if($allowedDeptIds === [], 403, 'Analytics access requires MD, Admin, Plan Editor, or Head of Function role.');
        }

        $years = DB::table('performance_plans')
            ->whereNotNull('published_revision')
            ->distinct()
            ->orderByDesc('year')
            ->pluck('year')
            ->map(fn ($y) => (int) $y)
            ->values()
            ->all();

        $defaultYear = $years[0] ?? (int) now()->year;
        $year = (int) ($request->query('year') ?: $defaultYear);
        abort_unless($year >= 2000 && $year <= 2100, 422, 'Choose a valid performance year.');

        $compareParam = $request->query('compare_year');
        $compareYear = $compareParam !== null && $compareParam !== ''
            ? (int) $compareParam
            : ($year - 1);
        abort_unless($compareYear >= 2000 && $compareYear <= 2100, 422, 'Choose a valid comparison year.');

        $deptFilter = $request->query('department_id') ? (int) $request->query('department_id') : null;
        if ($deptFilter !== null && $allowedDeptIds !== null && ! in_array($deptFilter, $allowedDeptIds, true)) {
            abort(403, 'Selected department is outside your scope.');
        }

        $departmentsQuery = DB::table('departments')->where('is_active', true)->orderBy('name');
        if ($allowedDeptIds !== null) {
            $departmentsQuery->whereIn('id', $allowedDeptIds);
        }
        $allDepartments = $departmentsQuery->get(['id', 'name', 'code']);

        $targetDeptIds = $deptFilter !== null
            ? [$deptFilter]
            : $allDepartments->pluck('id')->map(fn ($id) => (int) $id)->all();

        $currentStats = $this->yearStats($year, $targetDeptIds);
        $previousStats = $this->yearStats($compareYear, $targetDeptIds);

        $departmentRows = [];
        foreach ($allDepartments as $dept) {
            $did = (int) $dept->id;
            if ($deptFilter !== null && $did !== $deptFilter) {
                continue;
            }
            $cur = $currentStats['by_dept'][$did] ?? ['weighted_sum' => 0, 'weight_sum' => 0, 'count' => 0, 'overdue' => 0, 'pending' => 0, 'unassigned' => 0, 'completed' => 0];
            $prev = $previousStats['by_dept'][$did] ?? ['weighted_sum' => 0, 'weight_sum' => 0, 'count' => 0, 'overdue' => 0, 'pending' => 0, 'unassigned' => 0, 'completed' => 0];

            $curAvg = $cur['weight_sum'] > 0 ? round($cur['weighted_sum'] / $cur['weight_sum'], 2) : null;
            $prevAvg = $prev['weight_sum'] > 0 ? round($prev['weighted_sum'] / $prev['weight_sum'], 2) : null;
            $delta = ($curAvg !== null && $prevAvg !== null) ? round($curAvg - $prevAvg, 2) : null;

            $departmentRows[] = [
                'id' => $did,
                'name' => $dept->name,
                'code' => $dept->code,
                'current_avg' => $curAvg,
                'previous_avg' => $prevAvg,
                'delta' => $delta,
                'current_activities' => $cur['count'],
                'previous_activities' => $prev['count'],
                'completed' => $cur['completed'],
                'overdue' => $cur['overdue'],
                'pending' => $cur['pending'],
                'unassigned' => $cur['unassigned'],
            ];
        }

        usort($departmentRows, fn ($a, $b) => ($b['current_avg'] ?? -1) <=> ($a['current_avg'] ?? -1));

        $perspectives = ['Finance', 'Customer', 'Internal Processes', 'Learning & Growth'];
        $bscRows = [];
        foreach ($perspectives as $label) {
            $cur = $currentStats['by_bsc'][$label] ?? ['weighted_sum' => 0, 'weight_sum' => 0, 'count' => 0];
            $prev = $previousStats['by_bsc'][$label] ?? ['weighted_sum' => 0, 'weight_sum' => 0, 'count' => 0];
            $curAvg = $cur['weight_sum'] > 0 ? round($cur['weighted_sum'] / $cur['weight_sum'], 2) : null;
            $prevAvg = $prev['weight_sum'] > 0 ? round($prev['weighted_sum'] / $prev['weight_sum'], 2) : null;
            $bscRows[] = [
                'perspective' => $label,
                'current_avg' => $curAvg,
                'previous_avg' => $prevAvg,
                'delta' => ($curAvg !== null && $prevAvg !== null) ? round($curAvg - $prevAvg, 2) : null,
                'current_activities' => $cur['count'],
                'previous_activities' => $prev['count'],
            ];
        }

        $curOverall = $currentStats['overall']['weight_sum'] > 0
            ? round($currentStats['overall']['weighted_sum'] / $currentStats['overall']['weight_sum'], 2) : null;
        $prevOverall = $previousStats['overall']['weight_sum'] > 0
            ? round($previousStats['overall']['weighted_sum'] / $previousStats['overall']['weight_sum'], 2) : null;

        return response()->json([
            'year' => $year,
            'compare_year' => $compareYear,
            'years' => array_values(array_unique([$year, ...$years])),
            'has_compare_data' => $previousStats['overall']['count'] > 0,
            'departments_list' => $allDepartments,
            'summary' => [
                'current_avg' => $curOverall,
                'previous_avg' => $prevOverall,
                'delta' => ($curOverall !== null && $prevOverall !== null) ? round($curOverall - $prevOverall, 2) : null,
                'current_activities' => $currentStats['overall']['count'],
                'previous_activities' => $previousStats['overall']['count'],
                'completed' => $currentStats['overall']['completed'],
                'overdue' => $currentStats['overall']['overdue'],
                'pending' => $currentStats['overall']['pending'],
                'unassigned' => $currentStats['overall']['unassigned'],
            ],
            'departments' => $departmentRows,
            'balanced_scorecard' => $bscRows,
            'bottlenecks' => array_values(array_filter($departmentRows, fn ($d) => $d['overdue'] > 0 || $d['pending'] > 0)),
        ]);
    }

    private function normalizeBsc(?string $raw): string
    {
        $key = strtolower(trim((string) $raw));
        if (str_contains($key, 'finan')) {
            return 'Finance';
        }
        if (str_contains($key, 'cust') || str_contains($key, 'stake')) {
            return 'Customer';
        }
        if (str_contains($key, 'intern') || str_contains($key, 'proc') || str_contains($key, 'oper')) {
            return 'Internal Processes';
        }
        if (str_contains($key, 'learn') || str_contains($key, 'growth') || str_contains($key, 'peop')) {
            return 'Learning & Growth';
        }

        return 'General';
    }

    private function yearStats(int $year, array $deptIds): array
    {
        $overall = ['weighted_sum' => 0.0, 'weight_sum' => 0.0, 'count' => 0, 'overdue' => 0, 'pending' => 0, 'unassigned' => 0, 'completed' => 0];
        $byDept = [];
        $byBsc = [];

        if ($deptIds === []) {
            return ['overall' => $overall, 'by_dept' => $byDept, 'by_bsc' => $byBsc];
        }

        $today = now()->toDateString();
        $plans = DB::table('performance_plans')
            ->where('year', $year)
            ->whereNotNull('published_revision')
            ->get(['id', 'published_revision']);

        if ($plans->isEmpty()) {
            return ['overall' => $overall, 'by_dept' => $byDept, 'by_bsc' => $byBsc];
        }

        $planIds = $plans->pluck('id')->all();
        $assignments = DB::table('work_assignments')
            ->whereIn('plan_id', $planIds)
            ->get()
            ->groupBy(fn ($a) => $a->plan_id.':'.$a->activity_code);

        $pendingByAsgn = DB::table('delivery_tasks')
            ->whereIn('assignment_id', $assignments->flatten()->pluck('id')->all())
            ->where('is_active', true)
            ->where('status', 'submitted')
            ->selectRaw('assignment_id, COUNT(*) as cnt')
            ->groupBy('assignment_id')
            ->pluck('cnt', 'assignment_id');

        $snapshots = DB::table('performance_plan_versions')
            ->whereIn('plan_id', $planIds)
            ->get(['plan_id', 'version', 'snapshot'])
            ->keyBy(fn ($v) => $v->plan_id.':'.$v->version);

        foreach ($plans as $plan) {
            $snap = $snapshots->get($plan->id.':'.$plan->published_revision);
            $doc = $snap ? (json_decode($snap->snapshot ?? '{}', true) ?: []) : [];
            foreach ($doc['kpas'] ?? [] as $kpa) {
                $did = (int) ($kpa['department_id'] ?? 0);
                if (! in_array($did, $deptIds, true)) {
                    continue;
                }
                $kpaWeight = (float) ($kpa['weight'] ?? 0);
                $bsc = $this->normalizeBsc($kpa['category'] ?? null);
                foreach ($kpa['kpis'] ?? [] as $kpi) {
                    $kpiWeight = (float) ($kpi['weight'] ?? 0);
                    foreach ($kpi['activities'] ?? [] as $act) {
                        $actWeight = (float) ($act['weight'] ?? 0);
                        $w = $kpaWeight * $kpiWeight * $actWeight;
                        $asgn = $assignments->get($plan->id.':'.$act['code'])?->first();
                        $confirmed = $asgn ? (float) ($asgn->confirmed_progress ?? 0) : 0.0;
                        $due = $asgn?->due_date ? substr((string) $asgn->due_date, 0, 10) : ($act['due_date'] ?? null);
                        $isOverdue = $confirmed < 100 && $due && $due < $today;
                        $pending = $asgn ? (int) ($pendingByAsgn[$asgn->id] ?? 0) : 0;

                        $overall['weighted_sum'] += $w * $confirmed;
                        $overall['weight_sum'] += $w;
                        $overall['count']++;
                        if ($confirmed >= 100) {
                            $overall['completed']++;
                        }
                        if ($isOverdue) {
                            $overall['overdue']++;
                        }
                        $overall['pending'] += $pending;
                        if (! $asgn) {
                            $overall['unassigned']++;
                        }

                        if (! isset($byDept[$did])) {
                            $byDept[$did] = ['weighted_sum' => 0.0, 'weight_sum' => 0.0, 'count' => 0, 'overdue' => 0, 'pending' => 0, 'unassigned' => 0, 'completed' => 0];
                        }
                        $byDept[$did]['weighted_sum'] += $w * $confirmed;
                        $byDept[$did]['weight_sum'] += $w;
                        $byDept[$did]['count']++;
                        if ($confirmed >= 100) {
                            $byDept[$did]['completed']++;
                        }
                        if ($isOverdue) {
                            $byDept[$did]['overdue']++;
                        }
                        $byDept[$did]['pending'] += $pending;
                        if (! $asgn) {
                            $byDept[$did]['unassigned']++;
                        }

                        if (! isset($byBsc[$bsc])) {
                            $byBsc[$bsc] = ['weighted_sum' => 0.0, 'weight_sum' => 0.0, 'count' => 0];
                        }
                        $byBsc[$bsc]['weighted_sum'] += $w * $confirmed;
                        $byBsc[$bsc]['weight_sum'] += $w;
                        $byBsc[$bsc]['count']++;
                    }
                }
            }
        }

        return ['overall' => $overall, 'by_dept' => $byDept, 'by_bsc' => $byBsc];
    }
}
