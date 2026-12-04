<?php

namespace App\Http\Controllers;

use App\Http\Middleware\RequirePlanningAccess;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class AppraisalReportController extends Controller
{
    public const PERIODS = [
        'Q1' => 'Q1 Appraisal (Jan – Mar)',
        'Q2' => 'Q2 Appraisal (Apr – Jun)',
        'MID_YEAR' => 'Mid-Year Appraisal (H1)',
        'Q3' => 'Q3 Appraisal (Jul – Sep)',
        'Q4' => 'Q4 Appraisal (Oct – Dec)',
        'YEAR_END' => 'Year-End Final Appraisal',
    ];

    public function departmentSummary(Request $request, int $department, int $year): JsonResponse
    {
        abort_unless($year >= 2000 && $year <= 2100, 422, 'Choose a valid performance year.');
        $dept = DB::table('departments')->where('id', $department)->where('is_active', true)->first();
        abort_unless($dept, 404, 'Department not found.');
        $canFreeze = $this->authorizeDepartment($request, $department);

        $summary = $this->buildDepartmentSummary($dept, $year);
        $snapshots = DB::table('appraisal_snapshots as s')
            ->join('users as u', 'u.id', '=', 's.frozen_by')
            ->where('s.department_id', $department)
            ->where('s.year', $year)
            ->orderByDesc('s.frozen_at')
            ->get(['s.id', 's.department_id', 's.year', 's.period_code', 's.period_label', 's.note', 's.frozen_at', 'u.name as frozen_by_name']);

        return response()->json([
            ...$summary,
            'can_freeze' => $canFreeze,
            'periods' => self::PERIODS,
            'snapshots' => $snapshots,
        ]);
    }

    public function showSnapshot(Request $request, int $snapshot): JsonResponse
    {
        $record = DB::table('appraisal_snapshots as s')
            ->join('users as u', 'u.id', '=', 's.frozen_by')
            ->where('s.id', $snapshot)
            ->first(['s.*', 'u.name as frozen_by_name']);
        abort_unless($record, 404, 'Appraisal snapshot not found.');
        $this->authorizeDepartment($request, (int) $record->department_id);

        return response()->json([
            'id' => (int) $record->id,
            'department_id' => (int) $record->department_id,
            'year' => (int) $record->year,
            'period_code' => $record->period_code,
            'period_label' => $record->period_label,
            'note' => $record->note,
            'frozen_by_name' => $record->frozen_by_name,
            'frozen_at' => $record->frozen_at,
            'snapshot' => json_decode($record->snapshot, true),
        ]);
    }

    public function freeze(Request $request): JsonResponse
    {
        $data = $request->validate([
            'department_id' => ['required', 'integer', 'exists:departments,id'],
            'year' => ['required', 'integer', 'between:2000,2100'],
            'period_code' => ['required', Rule::in(array_keys(self::PERIODS))],
            'note' => ['nullable', 'string', 'max:1000'],
        ]);

        $canFreeze = $this->authorizeDepartment($request, (int) $data['department_id']);
        abort_unless($canFreeze, 403, 'Only department HOF, scoped Plan Editor or System Admin can freeze an appraisal period.');

        $dept = DB::table('departments')->where('id', $data['department_id'])->where('is_active', true)->first();
        abort_unless($dept, 404);

        $snapshotId = DB::transaction(function () use ($request, $dept, $data): int {
            DB::table('departments')->where('id', $dept->id)->lockForUpdate()->first();
            $exists = DB::table('appraisal_snapshots')
                ->where('department_id', $dept->id)
                ->where('year', $data['year'])
                ->where('period_code', $data['period_code'])
                ->exists();
            abort_if($exists, 409, 'This appraisal period has already been frozen for '.$dept->name.' ('.$data['year'].').');

            $payload = $this->buildDepartmentSummary($dept, (int) $data['year']);
            $id = DB::table('appraisal_snapshots')->insertGetId([
                'department_id' => (int) $dept->id,
                'year' => (int) $data['year'],
                'period_code' => $data['period_code'],
                'period_label' => self::PERIODS[$data['period_code']],
                'frozen_by' => $request->user()->id,
                'note' => $data['note'] ?? null,
                'snapshot' => json_encode($payload, JSON_THROW_ON_ERROR),
                'frozen_at' => now(),
            ]);

            DB::table('admin_activity')->insert([
                'actor_id' => $request->user()->id,
                'action' => 'appraisal.frozen',
                'subject' => $dept->name.' · '.$data['year'].' · '.$data['period_code'],
                'after_data' => json_encode(['snapshot_id' => $id, 'period' => $data['period_code'], 'note' => $data['note'] ?? null]),
                'created_at' => now(),
            ]);

            return $id;
        });

        return response()->json(['id' => $snapshotId, 'message' => self::PERIODS[$data['period_code']].' frozen and archived permanently.'], 201);
    }

    private function authorizeDepartment(Request $request, int $departmentId): bool
    {
        $user = $request->user();
        abort_unless($user && $user->is_active, 403);

        if ($user->system_role === 'md') {
            return false; // MD can view & export, never freeze/mutate
        }
        if ($user->system_role === 'super_admin') {
            return true;
        }
        if (RequirePlanningAccess::canEdit($user) && RequirePlanningAccess::departmentIds($user)->contains($departmentId)) {
            return true;
        }
        if ($user->system_role === 'plan_editor') {
            abort(403, 'Department outside your editor scope.');
        }

        $isHof = DB::table('department_memberships')
            ->where('user_id', $user->id)
            ->where('department_id', $departmentId)
            ->where('responsibility', 'hof')
            ->exists();
        abort_unless($isHof, 403, 'Department summary reports require MD, Admin, scoped Plan Editor or HOF access.');

        return true;
    }

    private function buildDepartmentSummary(object $dept, int $year): array
    {
        $allocation = app(PersonalAllocationController::class);
        $members = DB::table('department_memberships as m')
            ->join('users as u', 'u.id', '=', 'm.user_id')
            ->where('m.department_id', $dept->id)
            ->where('u.is_active', true)
            ->where('u.system_role', 'member')
            ->orderByRaw("CASE m.responsibility WHEN 'hof' THEN 1 WHEN 'manager' THEN 2 ELSE 3 END")
            ->orderBy('u.name')
            ->get([
                'u.id', 'u.name', 'u.employee_number', 'u.designation', 'u.grade',
                'm.responsibility', 'm.responsibility_title',
            ]);

        $closedDeductions = DB::table('service_incidents')
            ->where('responsible_department_id', $dept->id)
            ->where('year', $year)
            ->where('status', 'closed')
            ->where('deduction_pct', '>', 0)
            ->get();
        $asgnIds = $closedDeductions->pluck('work_assignment_id')->filter()->unique()->values()->all();
        $coOwnersByAsgn = $asgnIds === []
            ? collect()
            : DB::table('assignment_co_owners')
                ->whereIn('work_assignment_id', $asgnIds)
                ->get()
                ->groupBy('work_assignment_id');
        $tasksByAsgn = $asgnIds === []
            ? collect()
            : DB::table('delivery_tasks')
                ->whereIn('assignment_id', $asgnIds)
                ->where('is_active', true)
                ->get(['id', 'assignment_id', 'parent_task_id', 'assignee_id'])
                ->groupBy('assignment_id');
        $taskById = $tasksByAsgn->flatten(1)->keyBy('id');
        $deductionsByUser = collect();
        foreach ($closedDeductions as $inc) {
            if ($inc->target_task_id) {
                $targetTask = $taskById->get((int) $inc->target_task_id);
                $uids = collect([(int) ($targetTask?->assignee_id ?: $inc->responsible_user_id)])->filter();
            } else {
                $uids = collect([(int) $inc->responsible_user_id])->filter();
                if ($inc->work_assignment_id) {
                    $asgnTasks = $tasksByAsgn->get($inc->work_assignment_id) ?? collect();
                    $parentIds = $asgnTasks->pluck('parent_task_id')->filter()->map(fn ($id) => (int) $id)->flip();
                    $leafUids = $asgnTasks->filter(fn ($t) => ! $parentIds->has((int) $t->id))->pluck('assignee_id')->map(fn ($id) => (int) $id);
                    $uids = $uids->merge($leafUids)
                        ->merge(($coOwnersByAsgn->get($inc->work_assignment_id) ?? collect())->pluck('user_id')->map(fn ($id) => (int) $id));
                }
            }
            foreach ($uids->unique() as $uid) {
                $existingList = $deductionsByUser->get($uid, collect());
                $deductionsByUser->put($uid, $existingList->push($inc));
            }
        }

        $monthlyByUser = DB::table('monthly_kpi_submissions as s')
            ->join('performance_plans as p', 'p.id', '=', 's.plan_id')
            ->where('p.year', $year)
            ->get(['s.submitted_by', 's.status'])
            ->groupBy('submitted_by');

        $peopleRows = [];
        $confirmedSum = 0.0;
        $scoredCount = 0;

        foreach ($members as $member) {
            $live = $allocation->liveScore((int) $member->id, $year);
            $userDeductions = $deductionsByUser->get($member->id, collect());
            $userMonthly = $monthlyByUser->get($member->id, collect());
            $confirmed = $live['current'] ? round((float) $live['confirmed_completion'], 2) : null;
            if ($confirmed !== null) {
                $confirmedSum += $confirmed;
                $scoredCount++;
            }

            $timelinessScore = isset($live['timeliness']['score']) && $live['timeliness']['score'] !== null
                ? round((float) $live['timeliness']['score'], 2)
                : null;

            $peopleRows[] = [
                'user_id' => (int) $member->id,
                'employee_number' => $member->employee_number ?? '',
                'name' => $member->name,
                'designation' => $member->responsibility_title ?: ($member->designation ?? ''),
                'grade' => $member->grade ?? '',
                'responsibility' => $member->responsibility,
                'responsibility_count' => (int) $live['responsibility_count'],
                'confirmed_completion' => $confirmed,
                'timeliness_score' => $timelinessScore,
                'deduction_count' => $userDeductions->count(),
                'deduction_total_pct' => round((float) $userDeductions->sum('deduction_pct'), 2),
                'monthly_submissions' => $userMonthly->count(),
                'monthly_approved' => $userMonthly->where('status', 'approved')->count(),
            ];
        }

        $hof = $members->firstWhere('responsibility', 'hof');
        $md = DB::table('users')->where('system_role', 'md')->where('is_active', true)->first(['name', 'employee_number', 'designation']);

        return [
            'department' => [
                'id' => (int) $dept->id,
                'name' => $dept->name,
                'code' => $dept->code,
                'hof_name' => $hof?->name ?? 'Not assigned',
                'hof_epf' => $hof?->employee_number ?? '',
            ],
            'md' => [
                'name' => $md?->name ?? 'Managing Director',
                'designation' => $md?->designation ?: 'Managing Director',
            ],
            'year' => $year,
            'generated_at' => now('Asia/Colombo')->format('Y-m-d H:i'),
            'totals' => [
                'total_people' => count($peopleRows),
                'people_with_work' => $scoredCount,
                'average_confirmed_pct' => $scoredCount > 0 ? round($confirmedSum / $scoredCount, 2) : 0.0,
                'total_deductions' => (int) collect($peopleRows)->sum('deduction_count'),
            ],
            'people' => $peopleRows,
        ];
    }
}
