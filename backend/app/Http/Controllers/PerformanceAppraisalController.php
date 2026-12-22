<?php

namespace App\Http\Controllers;

use App\Http\Middleware\RequirePlanningAccess;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

class PerformanceAppraisalController extends Controller
{
    public const DEFAULT_COMPETENCIES = [
        ['no' => '01', 'title' => 'PLANNING AND ORGANIZING', 'description' => "Good at planning and organizing tasks, effectively prioritizing work, and managing others' time to consistently meet deadlines."],
        ['no' => '02', 'title' => 'COMMUNICATION / LISTENING / UNDERSTANDABILITY', 'description' => "Expresses ideas verbally and in writing clearly and firmly to persuade/convince others by explaining/listening to other people's ideas attentively."],
        ['no' => '03', 'title' => 'TEAM WORK & ATTITUDE', 'description' => 'Team up and promote mutual trust and pull together towards a set of shared goals & objectives while being flexible and adaptable.'],
        ['no' => '04', 'title' => 'ACCURACY & TIMELY MANNER', 'description' => 'Completes the tasks within the given deadlines for the agreed time frames, and can always rely on the information provided with accuracy.'],
        ['no' => '05', 'title' => 'SELF-MOTIVATION', 'description' => 'A self-starter to works energetically and enthusiastically. Ready to face new situations with confidence, even in the face of frustration. Demonstrates a commitment and willingness to take up additional responsibilities.'],
        ['no' => '06', 'title' => 'PROBLEM SOLVING & DECISION MAKING', 'description' => 'Finding ways to succeed with innovative solutions that improve the organizational systems and procedures, and make effective and appropriate decisions on time.'],
    ];

    public static function formatRecord(?object $record, ?object $actor = null, ?int $ownerId = null): array
    {
        $savedComp = $record && $record->competencies ? (json_decode($record->competencies, true) ?: []) : [];
        $compByNo = [];
        foreach ($savedComp as $item) {
            if (is_array($item) && isset($item['no'])) {
                $compByNo[(string) $item['no']] = $item;
            }
        }
        $competencies = [];
        foreach (self::DEFAULT_COMPETENCIES as $def) {
            $existing = $compByNo[$def['no']] ?? [];
            $competencies[] = [
                'no' => $def['no'],
                'title' => $def['title'],
                'description' => $def['description'],
                'self_rating' => isset($existing['self_rating']) && $existing['self_rating'] !== '' && $existing['self_rating'] !== null
                    ? (float) $existing['self_rating'] : null,
                'supervisor_rating' => isset($existing['supervisor_rating']) && $existing['supervisor_rating'] !== '' && $existing['supervisor_rating'] !== null
                    ? (float) $existing['supervisor_rating'] : null,
            ];
        }

        $kpiSelfScores = $record && $record->kpi_self_scores ? (json_decode($record->kpi_self_scores, true) ?: []) : [];
        $extraSelfScores = $record && $record->extra_self_scores ? (json_decode($record->extra_self_scores, true) ?: []) : [];

        return [
            'id' => $record ? (int) $record->id : null,
            'owner_id' => $ownerId ?? ($record ? (int) $record->owner_id : null),
            'year' => $record ? (int) $record->year : null,
            'kpi_self_scores' => is_array($kpiSelfScores) ? $kpiSelfScores : [],
            'extra_self_scores' => is_array($extraSelfScores) ? $extraSelfScores : [],
            'competencies' => $competencies,
            'kpi_self_total' => $record && $record->kpi_self_total !== null ? (float) $record->kpi_self_total : null,
            'kpi_supervisor_total' => $record && $record->kpi_supervisor_total !== null ? (float) $record->kpi_supervisor_total : null,
            'competency_self_total' => $record && $record->competency_self_total !== null ? (float) $record->competency_self_total : null,
            'competency_supervisor_total' => $record && $record->competency_supervisor_total !== null ? (float) $record->competency_supervisor_total : null,
            'final_self_score' => $record && $record->final_self_score !== null ? (float) $record->final_self_score : null,
            'final_supervisor_score' => $record && $record->final_supervisor_score !== null ? (float) $record->final_supervisor_score : null,
            'final_grade' => $record?->final_grade ?? null,
            'training_employee' => $record?->training_employee ?? '',
            'training_supervisor' => $record?->training_supervisor ?? '',
            'transfer_employee' => $record?->transfer_employee ?? '',
            'transfer_supervisor' => $record?->transfer_supervisor ?? '',
            'appraisee_comment' => $record?->appraisee_comment ?? '',
            'appraisee_agreed' => $record?->appraisee_agreed ?? '',
            'status' => $record?->status ?? 'draft',
            'self_submitted_at' => $record?->self_submitted_at ?? null,
            'reviewed_at' => $record?->reviewed_at ?? null,
            'updated_at' => $record?->updated_at ?? null,
        ];
    }

    public static function gradeFor(?float $score): ?string
    {
        if ($score === null) {
            return null;
        }
        if ($score >= 81) {
            return 'Outstanding (A)';
        }
        if ($score >= 66) {
            return 'Excellent (B)';
        }

        return 'Good (C)';
    }

    public static function forOwnerYear(int $ownerId, int $year): array
    {
        if (! Schema::hasTable('performance_appraisals')) {
            return self::formatRecord(null, null, $ownerId);
        }
        $record = DB::table('performance_appraisals')
            ->where('owner_id', $ownerId)
            ->where('year', $year)
            ->first();
        $formatted = self::formatRecord($record, null, $ownerId);
        $formatted['year'] = $year;

        return $formatted;
    }

    public function show(Request $request, int $owner, int $year): JsonResponse
    {
        abort_unless($year >= 2000 && $year <= 2100, 422, 'Choose a valid performance year.');
        $actor = $request->user();
        abort_unless($actor && $actor->is_active, 403);
        abort_unless(DB::table('users')->where('id', $owner)->where('is_active', true)->exists(), 404, 'Team member not found.');

        [$canView, $canEditSelf, $canEditSupervisor] = $this->permissions($actor, $owner);
        abort_unless($canView, 403, 'You are not authorized to view this appraisal.');

        $appraisal = self::forOwnerYear($owner, $year);

        return response()->json([
            'appraisal' => $appraisal,
            'can_edit_self' => $canEditSelf,
            'can_edit_supervisor' => $canEditSupervisor,
        ]);
    }

    public function save(Request $request, int $owner, int $year): JsonResponse
    {
        abort_unless($year >= 2000 && $year <= 2100, 422, 'Choose a valid performance year.');
        $actor = $request->user();
        abort_unless($actor && $actor->is_active, 403);
        abort_unless(DB::table('users')->where('id', $owner)->where('is_active', true)->exists(), 404, 'Team member not found.');

        [$canView, $canEditSelf, $canEditSupervisor] = $this->permissions($actor, $owner);
        abort_unless($canView && ($canEditSelf || $canEditSupervisor), 403, 'You are not authorized to update this appraisal.');

        $data = $request->validate([
            'kpi_self_scores' => ['nullable', 'array'],
            'extra_self_scores' => ['nullable', 'array'],
            'competencies' => ['nullable', 'array', 'max:6'],
            'competencies.*.no' => ['required_with:competencies', 'string', 'max:4'],
            'competencies.*.self_rating' => ['nullable', 'numeric', 'between:0,5'],
            'competencies.*.supervisor_rating' => ['nullable', 'numeric', 'between:0,5'],
            'kpi_supervisor_total' => ['nullable', 'numeric', 'between:0,100'],
            'training_employee' => ['nullable', 'string', 'max:2000'],
            'training_supervisor' => ['nullable', 'string', 'max:2000'],
            'transfer_employee' => ['nullable', 'string', 'max:2000'],
            'transfer_supervisor' => ['nullable', 'string', 'max:2000'],
            'appraisee_comment' => ['nullable', 'string', 'max:2000'],
            'appraisee_agreed' => ['nullable', 'in:,agreed,disagreed'],
            'submit_action' => ['nullable', 'in:draft,submit_self,mark_reviewed'],
        ]);

        $existing = DB::table('performance_appraisals')
            ->where('owner_id', $owner)
            ->where('year', $year)
            ->first();

        $current = self::formatRecord($existing, $actor, $owner);

        // Self-evaluation KPI scores
        $kpiSelfScores = $current['kpi_self_scores'];
        if ($canEditSelf && array_key_exists('kpi_self_scores', $data) && is_array($data['kpi_self_scores'])) {
            $clean = [];
            foreach ($data['kpi_self_scores'] as $key => $val) {
                if ($val === '' || $val === null || ! is_numeric($val)) {
                    continue;
                }
                $num = round(max(0, min(100, (float) $val)), 2);
                $clean[mb_substr((string) $key, 0, 120)] = $num;
            }
            $kpiSelfScores = $clean;
        }

        $extraSelfScores = $current['extra_self_scores'];
        if ($canEditSelf && array_key_exists('extra_self_scores', $data) && is_array($data['extra_self_scores'])) {
            $clean = [];
            foreach ($data['extra_self_scores'] as $key => $val) {
                if ($val === '' || $val === null || ! is_numeric($val)) {
                    continue;
                }
                $num = round(max(0, min(100, (float) $val)), 2);
                $clean[mb_substr((string) $key, 0, 60)] = $num;
            }
            $extraSelfScores = $clean;
        }

        // Competencies 01–06 (each rated 0–5, total max 30)
        $incomingCompByNo = [];
        foreach ($data['competencies'] ?? [] as $item) {
            $incomingCompByNo[(string) $item['no']] = $item;
        }
        $competencies = [];
        $compSelfSum = 0.0;
        $hasCompSelf = false;
        $compSupSum = 0.0;
        $hasCompSup = false;

        foreach ($current['competencies'] as $base) {
            $no = $base['no'];
            $in = $incomingCompByNo[$no] ?? [];
            $selfRating = $base['self_rating'];
            if ($canEditSelf && array_key_exists('self_rating', $in)) {
                $selfRating = ($in['self_rating'] === null || $in['self_rating'] === '') ? null : round((float) $in['self_rating'], 2);
            }
            $supRating = $base['supervisor_rating'];
            if ($canEditSupervisor && array_key_exists('supervisor_rating', $in)) {
                $supRating = ($in['supervisor_rating'] === null || $in['supervisor_rating'] === '') ? null : round((float) $in['supervisor_rating'], 2);
            }
            if ($selfRating !== null) {
                $compSelfSum += $selfRating;
                $hasCompSelf = true;
            }
            if ($supRating !== null) {
                $compSupSum += $supRating;
                $hasCompSup = true;
            }
            $competencies[] = [
                'no' => $no,
                'self_rating' => $selfRating,
                'supervisor_rating' => $supRating,
            ];
        }

        $kpiSelfTotal = count($kpiSelfScores) > 0 ? round(min(100.0, array_sum($kpiSelfScores)), 2) : null;
        $kpiSupTotal = $current['kpi_supervisor_total'];
        if ($canEditSupervisor && array_key_exists('kpi_supervisor_total', $data)) {
            $kpiSupTotal = $data['kpi_supervisor_total'] !== null && $data['kpi_supervisor_total'] !== ''
                ? round((float) $data['kpi_supervisor_total'], 2) : null;
        }

        $compSelfTotal = $hasCompSelf ? round(min(30.0, $compSelfSum), 2) : null;
        $compSupTotal = $hasCompSup ? round(min(30.0, $compSupSum), 2) : null;

        // Weighted Final Score: KPI 70% + Competencies 30% = 100%
        $finalSelf = ($kpiSelfTotal !== null || $compSelfTotal !== null)
            ? round((($kpiSelfTotal ?? 0) * 0.70) + ($compSelfTotal ?? 0), 2)
            : null;
        $finalSup = ($kpiSupTotal !== null || $compSupTotal !== null)
            ? round((($kpiSupTotal ?? 0) * 0.70) + ($compSupTotal ?? 0), 2)
            : null;

        $finalGrade = self::gradeFor($finalSup ?? $finalSelf);

        $status = $current['status'] ?: 'draft';
        $selfSubmittedAt = $current['self_submitted_at'];
        $reviewedAt = $current['reviewed_at'];
        $reviewedBy = $existing?->reviewed_by ?? null;
        $action = $data['submit_action'] ?? 'draft';

        if ($action === 'submit_self' && $canEditSelf) {
            $status = $status === 'reviewed' ? 'reviewed' : 'self_submitted';
            $selfSubmittedAt = now();
        } elseif ($action === 'mark_reviewed' && $canEditSupervisor) {
            $status = 'reviewed';
            $reviewedAt = now();
            $reviewedBy = (int) $actor->id;
        }

        $payload = [
            'kpi_self_scores' => json_encode($kpiSelfScores),
            'extra_self_scores' => json_encode($extraSelfScores),
            'competencies' => json_encode($competencies),
            'kpi_self_total' => $kpiSelfTotal,
            'kpi_supervisor_total' => $kpiSupTotal,
            'competency_self_total' => $compSelfTotal,
            'competency_supervisor_total' => $compSupTotal,
            'final_self_score' => $finalSelf,
            'final_supervisor_score' => $finalSup,
            'final_grade' => $finalGrade,
            'training_employee' => $canEditSelf && array_key_exists('training_employee', $data) ? $data['training_employee'] : $current['training_employee'],
            'training_supervisor' => $canEditSupervisor && array_key_exists('training_supervisor', $data) ? $data['training_supervisor'] : $current['training_supervisor'],
            'transfer_employee' => $canEditSelf && array_key_exists('transfer_employee', $data) ? $data['transfer_employee'] : $current['transfer_employee'],
            'transfer_supervisor' => $canEditSupervisor && array_key_exists('transfer_supervisor', $data) ? $data['transfer_supervisor'] : $current['transfer_supervisor'],
            'appraisee_comment' => $canEditSelf && array_key_exists('appraisee_comment', $data) ? $data['appraisee_comment'] : $current['appraisee_comment'],
            'appraisee_agreed' => $canEditSelf && array_key_exists('appraisee_agreed', $data) ? ($data['appraisee_agreed'] ?: null) : ($current['appraisee_agreed'] ?: null),
            'status' => $status,
            'self_submitted_at' => $selfSubmittedAt,
            'reviewed_at' => $reviewedAt,
            'reviewed_by' => $reviewedBy,
            'updated_by' => (int) $actor->id,
            'updated_at' => now(),
        ];

        if ($existing) {
            DB::table('performance_appraisals')->where('id', $existing->id)->update($payload);
        } else {
            DB::table('performance_appraisals')->insert([
                ...$payload,
                'owner_id' => $owner,
                'year' => $year,
                'created_at' => now(),
            ]);
        }

        $message = $action === 'submit_self'
            ? 'Self evaluation & appraisal submitted successfully.'
            : ($action === 'mark_reviewed'
                ? 'Supervisor evaluation saved and marked as reviewed.'
                : 'Self evaluation & appraisal saved.');

        return response()->json([
            'message' => $message,
            'appraisal' => self::forOwnerYear($owner, $year),
            'can_edit_self' => $canEditSelf,
            'can_edit_supervisor' => $canEditSupervisor,
        ]);
    }

    /** @return array{0: bool, 1: bool, 2: bool} [canView, canEditSelf, canEditSupervisor] */
    private function permissions(object $actor, int $ownerId): array
    {
        if ((int) $actor->id === $ownerId) {
            return [true, true, false];
        }
        if ($actor->system_role === 'md') {
            return [true, false, false];
        }
        if ($actor->system_role === 'super_admin') {
            return [true, true, true];
        }
        if (RequirePlanningAccess::canEdit($actor)) {
            $editorDepts = RequirePlanningAccess::departmentIds($actor);
            $inScope = DB::table('department_memberships')
                ->where('user_id', $ownerId)
                ->whereIn('department_id', $editorDepts)
                ->exists();

            return [$inScope, false, false];
        }

        // HOF of shared department
        $hofDepts = DB::table('department_memberships as m')
            ->join('departments as d', 'd.id', '=', 'm.department_id')
            ->where('m.user_id', $actor->id)
            ->where('m.responsibility', 'hof')
            ->where('d.is_active', true)
            ->pluck('m.department_id')
            ->map(fn ($id) => (int) $id)
            ->all();

        if ($hofDepts !== []) {
            $inHofDept = DB::table('department_memberships')
                ->where('user_id', $ownerId)
                ->whereIn('department_id', $hofDepts)
                ->exists();
            if ($inHofDept) {
                return [true, false, true];
            }
        }

        // Direct or indirect supervisor in reporting tree
        if (SourceDocumentController::isAboveInHierarchy((int) $actor->id, $ownerId)) {
            return [true, false, true];
        }

        return [false, false, false];
    }
}
