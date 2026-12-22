<?php

namespace App\Http\Controllers;

use App\Http\Middleware\RequirePlanningAccess;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Symfony\Component\HttpFoundation\StreamedResponse;
use ZipArchive;

class SourceDocumentController extends Controller
{
    /** Check whether $actorId sits anywhere above $subjectUserId in reporting_relationships (optionally scoped to one department). */
    public static function isAboveInHierarchy(int $actorId, int $subjectUserId, ?int $departmentId = null): bool
    {
        if ($actorId === $subjectUserId) {
            return true;
        }
        $edges = WorkReadCache::reportingEdges();
        if ($departmentId !== null) {
            $edges = $edges->filter(fn ($e) => (int) $e->department_id === $departmentId);
        }
        $byUser = $edges->groupBy('user_id');
        $queue = [$subjectUserId];
        $visited = [$subjectUserId => true];
        $depth = 0;

        while ($queue !== [] && $depth < 12) {
            $nextQueue = [];
            foreach ($queue as $current) {
                foreach ($byUser->get($current) ?? collect() as $edge) {
                    $managerId = (int) $edge->manager_id;
                    $edgeDeptId = (int) $edge->department_id;
                    if (! WorkReadCache::isActiveMember($managerId, $edgeDeptId)) {
                        continue;
                    }
                    if ($managerId === $actorId) {
                        return true;
                    }
                    if (! isset($visited[$managerId])) {
                        $visited[$managerId] = true;
                        $nextQueue[] = $managerId;
                    }
                }
            }
            $queue = $nextQueue;
            $depth++;
        }

        return false;
    }

    /** Return all user IDs below $actorId in reporting_relationships, mapped to 'direct_report' | 'team_member'. */
    private function subordinateRoles(int $actorId): array
    {
        $edges = WorkReadCache::reportingEdges();
        $byManager = $edges->groupBy('manager_id');
        $roles = [];
        $queue = [[$actorId, 0]];
        $visited = [$actorId => true];

        while ($queue !== []) {
            [$current, $level] = array_shift($queue);
            if ($level >= 12) {
                continue;
            }
            foreach ($byManager->get($current) ?? collect() as $edge) {
                $childId = (int) $edge->user_id;
                if (! isset($visited[$childId])) {
                    $visited[$childId] = true;
                    $roles[$childId] = $level === 0 ? 'direct_report' : 'team_member';
                    $queue[] = [$childId, $level + 1];
                }
            }
        }

        return $roles;
    }

    /** Determine whether $actor can view/download documents owned by $ownerId. */
    public function canAccessUserDocuments(object $actor, int $ownerId, ?int $departmentId = null): bool
    {
        if (! $actor->is_active) {
            return false;
        }
        if ((int) $actor->id === $ownerId) {
            return true;
        }
        if (in_array($actor->system_role, ['super_admin', 'md'], true)) {
            return true;
        }
        if (RequirePlanningAccess::canEdit($actor)) {
            $editorDepts = RequirePlanningAccess::departmentIds($actor);
            if ($departmentId !== null) {
                if ($editorDepts->contains($departmentId)) {
                    return true;
                }
            } elseif (DB::table('department_memberships')
                ->where('user_id', $ownerId)
                ->whereIn('department_id', $editorDepts)
                ->exists()) {
                return true;
            }
            if ($actor->system_role === 'plan_editor') {
                return false;
            }
        }

        // HOF can view all members in departments they lead
        $hofDepts = DB::table('department_memberships as m')
            ->join('departments as d', 'd.id', '=', 'm.department_id')
            ->where('m.user_id', $actor->id)
            ->where('m.responsibility', 'hof')
            ->where('d.is_active', true)
            ->pluck('m.department_id')
            ->map(fn ($id) => (int) $id)
            ->all();

        if ($hofDepts !== []) {
            if ($departmentId !== null) {
                if (in_array($departmentId, $hofDepts, true)) {
                    return true;
                }
            } elseif (DB::table('department_memberships')->where('user_id', $ownerId)->whereIn('department_id', $hofDepts)->exists()) {
                return true;
            }
        }

        return self::isAboveInHierarchy((int) $actor->id, $ownerId, $departmentId);
    }

    /** Main Evaluation Documents workspace endpoint. */
    public function workspace(Request $request): JsonResponse
    {
        $actor = $request->user();
        abort_unless($actor && $actor->is_active, 403);

        $availableYears = DB::table('performance_plans')->distinct()->orderByDesc('year')->pluck('year')
            ->merge(DB::table('source_documents')->distinct()->orderByDesc('year')->pluck('year'))
            ->map(fn ($y) => (int) $y)
            ->unique()
            ->sortDesc()
            ->values()
            ->all();

        $defaultYear = $availableYears[0] ?? (int) now('Asia/Colombo')->format('Y');
        $year = (int) ($request->query('year') ?: $defaultYear);
        abort_unless($year >= 2000 && $year <= 2100, 422, 'Choose a valid performance year.');

        $deptFilter = $request->query('department_id') ? (int) $request->query('department_id') : null;
        [$visibleUserIds, $relationshipMap, $departments] = $this->visibleScope($actor, $deptFilter);

        $documents = $this->collectUnifiedDocuments($visibleUserIds, $year, $actor, $deptFilter);

        // For org-wide roles (MD / Admin) with no department filter, keep the people list fast and focused
        // on people who have documents plus department HOFs; when a department is selected, show all active members.
        $orgWideUnfiltered = in_array($actor->system_role, ['super_admin', 'md'], true) && $deptFilter === null;
        $peopleIds = $visibleUserIds;
        if ($orgWideUnfiltered) {
            $withDocs = $documents->pluck('owner_user_id')->unique()->all();
            $hofIds = DB::table('department_memberships')->where('responsibility', 'hof')->pluck('user_id')->map(fn ($id) => (int) $id)->all();
            $peopleIds = array_values(array_unique([...$withDocs, ...$hofIds]));
        }

        $peopleRows = $peopleIds === [] ? collect() : DB::table('users as u')
            ->leftJoin('department_memberships as m', 'm.user_id', '=', 'u.id')
            ->leftJoin('departments as d', 'd.id', '=', 'm.department_id')
            ->whereIn('u.id', $peopleIds)
            ->where('u.is_active', true)
            ->orderBy('u.name')
            ->get([
                'u.id', 'u.name', 'u.employee_number', 'u.designation', 'u.grade',
                'm.department_id', 'm.responsibility', 'd.name as department_name',
            ])
            ->groupBy('id');

        $docsByOwner = $documents->groupBy('owner_user_id');
        $people = [];
        foreach ($peopleRows as $uid => $rows) {
            $first = $rows->first();
            $ownerDocs = $docsByOwner->get((int) $uid) ?? collect();
            $people[] = [
                'id' => (int) $first->id,
                'name' => $first->name,
                'employee_number' => $first->employee_number,
                'designation' => $first->designation,
                'grade' => $first->grade,
                'department_id' => $first->department_id ? (int) $first->department_id : null,
                'department_name' => $first->department_name ?: 'Organization',
                'responsibility' => $first->responsibility ?: 'member',
                'relationship' => $relationshipMap[(int) $uid] ?? ((int) $uid === (int) $actor->id ? 'self' : 'team_member'),
                'document_count' => $ownerDocs->count(),
                'source_doc_count' => $ownerDocs->where('source_kind', 'source_document')->count(),
                'submission_doc_count' => $ownerDocs->where('source_kind', 'submission_proof')->count(),
                'folder_name' => $this->personFolderName($first),
            ];
        }

        usort($people, function (array $a, array $b): int {
            $rank = ['self' => 0, 'direct_report' => 1, 'team_member' => 2];
            $ra = $rank[$a['relationship']] ?? 2;
            $rb = $rank[$b['relationship']] ?? 2;
            if ($ra !== $rb) {
                return $ra <=> $rb;
            }
            if ($a['document_count'] !== $b['document_count']) {
                return $b['document_count'] <=> $a['document_count'];
            }

            return strcmp($a['name'], $b['name']);
        });

        $canUpload = $actor->system_role === 'member';
        $myActivities = $canUpload ? $this->uploadableActivitiesForUser((int) $actor->id, $year) : [];

        return response()->json([
            'year' => $year,
            'years' => $availableYears !== [] ? $availableYears : [$year],
            'can_upload' => $canUpload,
            'allowed_extensions' => EvidenceAttachmentController::ALLOWED_EXTENSIONS,
            'departments' => $departments,
            'people' => $people,
            'documents' => $documents->map(function (array $doc): array {
                unset($doc['stored_path']);

                return $doc;
            })->values()->all(),
            'my_activities' => $myActivities,
        ]);
    }

    /** List source documents + submission proofs for a single assignment (for inline modal on activities/tasks). */
    public function forAssignment(Request $request, int $assignment): JsonResponse
    {
        $actor = $request->user();
        abort_unless($actor && $actor->is_active, 403);

        $row = DB::table('work_assignments')->find($assignment);
        abort_unless($row, 404, 'Activity assignment not found.');

        $canUpload = $this->canUploadToAssignment($actor, $row);
        $canView = $canUpload || $this->canAccessUserDocuments($actor, (int) $row->assignee_id, (int) $row->department_id);
        abort_unless($canView, 403, 'You are not authorized to view documents for this activity.');

        $plan = DB::table('performance_plans')->find($row->plan_id);
        $planMeta = $plan ? $this->loadPlanActivityLookup([(int) $plan->id]) : [];
        $actMeta = $planMeta[(int) $row->plan_id][$row->activity_code] ?? null;

        $sourceDocs = DB::table('source_documents as d')
            ->join('users as u', 'u.id', '=', 'd.uploaded_by')
            ->join('users as o', 'o.id', '=', 'd.owner_user_id')
            ->where('d.work_assignment_id', $assignment)
            ->orderByDesc('d.id')
            ->get([
                'd.*',
                'u.name as uploaded_by_name', 'u.employee_number as uploaded_by_epf',
                'o.name as owner_name', 'o.employee_number as owner_epf',
            ])
            ->filter(fn ($doc) => $canUpload || $this->canAccessUserDocuments($actor, (int) $doc->owner_user_id, (int) $doc->department_id))
            ->map(fn ($doc) => [
                'id' => (int) $doc->id,
                'source_kind' => 'source_document',
                'document_label' => $doc->document_label,
                'note' => $doc->note,
                'original_name' => $doc->original_name,
                'mime_type' => $doc->mime_type,
                'size_bytes' => (int) $doc->size_bytes,
                'owner_user_id' => (int) $doc->owner_user_id,
                'owner_name' => $doc->owner_name,
                'owner_epf' => $doc->owner_epf,
                'uploaded_by_name' => $doc->uploaded_by_name,
                'created_at' => $doc->created_at,
                'download_url' => '/api/evaluation-documents/'.$doc->id.'/download',
                'can_delete' => (int) $doc->uploaded_by === (int) $actor->id || $actor->system_role === 'super_admin',
            ])
            ->values()
            ->all();

        $submissionDocs = DB::table('evidence_attachments as e')
            ->join('task_submissions as s', function ($join): void {
                $join->on('s.id', '=', 'e.attachable_id')->where('e.attachable_type', 'task_submission');
            })
            ->join('delivery_tasks as t', 't.id', '=', 's.task_id')
            ->join('users as u', 'u.id', '=', 'e.uploaded_by')
            ->where('t.assignment_id', $assignment)
            ->orderByDesc('e.id')
            ->get([
                'e.id', 'e.original_name', 'e.mime_type', 'e.size_bytes', 'e.created_at', 'e.uploaded_by',
                's.submitted_by', 's.decision', 't.title as task_title', 't.assignee_id',
                'u.name as uploaded_by_name', 'u.employee_number as uploaded_by_epf',
            ])
            ->filter(fn ($doc) => $canUpload || $this->canAccessUserDocuments($actor, (int) $doc->uploaded_by, (int) $row->department_id))
            ->map(fn ($doc) => [
                'id' => (int) $doc->id,
                'source_kind' => 'submission_proof',
                'document_label' => 'Task submission proof ('.($doc->decision ?: 'pending').')',
                'note' => $doc->task_title,
                'original_name' => $doc->original_name,
                'mime_type' => $doc->mime_type,
                'size_bytes' => (int) $doc->size_bytes,
                'owner_user_id' => (int) $doc->uploaded_by,
                'owner_name' => $doc->uploaded_by_name,
                'owner_epf' => $doc->uploaded_by_epf,
                'uploaded_by_name' => $doc->uploaded_by_name,
                'created_at' => $doc->created_at,
                'download_url' => '/api/attachments/'.$doc->id,
                'can_delete' => false,
            ])
            ->values()
            ->all();

        $options = self::parseSourceDocumentOptions($actMeta['source_document'] ?? null);
        $checklist = [];
        $completedCount = 0;
        foreach ($options as $idx => $opt) {
            $normOpt = mb_strtolower(trim($opt));
            $matched = array_values(array_filter($sourceDocs, function (array $doc) use ($normOpt): bool {
                $normLabel = mb_strtolower(trim((string) ($doc['document_label'] ?? '')));

                return $normLabel !== '' && ($normLabel === $normOpt || str_starts_with($normLabel, $normOpt) || str_starts_with($normOpt, $normLabel));
            }));
            $isUploaded = count($matched) > 0;
            if ($isUploaded) {
                $completedCount++;
            }
            $checklist[] = [
                'index' => $idx + 1,
                'label' => $opt,
                'uploaded' => $isUploaded,
                'count' => count($matched),
                'files' => array_map(fn (array $d) => [
                    'id' => $d['id'],
                    'original_name' => $d['original_name'],
                    'size_bytes' => $d['size_bytes'],
                    'download_url' => $d['download_url'],
                ], $matched),
            ];
        }
        $totalChecklist = count($checklist);

        return response()->json([
            'work_assignment_id' => (int) $row->id,
            'can_upload' => $canUpload,
            'activity' => $actMeta,
            'source_document_options' => $options,
            'checklist' => $checklist,
            'checklist_summary' => [
                'total' => $totalChecklist,
                'completed' => $completedCount,
                'missing' => max(0, $totalChecklist - $completedCount),
                'pct' => $totalChecklist > 0 ? (int) round(($completedCount / $totalChecklist) * 100) : 0,
            ],
            'documents' => [...$sourceDocs, ...$submissionDocs],
        ]);
    }

    /** Upload 1-5 Source Documents for Evaluation for an activity/task. */
    public function upload(Request $request): JsonResponse
    {
        $actor = $request->user();
        abort_unless($actor && $actor->is_active && $actor->system_role === 'member', 403, 'Only active team members can upload source documents.');

        $data = $request->validate([
            'work_assignment_id' => ['required', 'integer', 'min:1'],
            'task_id' => ['nullable', 'integer', 'min:1'],
            'document_label' => ['nullable', 'string', 'max:255'],
            'note' => ['nullable', 'string', 'max:1000'],
            'files' => ['required', 'array', 'min:1', 'max:5'],
            'files.*' => ['required', 'file', 'max:15360', 'extensions:'.implode(',', EvidenceAttachmentController::ALLOWED_EXTENSIONS)],
        ]);

        $assignment = DB::table('work_assignments')->find((int) $data['work_assignment_id']);
        abort_unless($assignment, 404, 'Activity assignment not found.');
        abort_unless($this->canUploadToAssignment($actor, $assignment), 403, 'You are not assigned to this activity.');

        $task = null;
        if (! empty($data['task_id'])) {
            $task = DB::table('delivery_tasks')
                ->where('id', (int) $data['task_id'])
                ->where('assignment_id', $assignment->id)
                ->first();
            abort_unless($task, 422, 'The selected task does not match this activity.');
        }

        $plan = DB::table('performance_plans')->find($assignment->plan_id);
        abort_unless($plan, 404, 'Source performance plan not found.');

        $planMeta = $this->loadPlanActivityLookup([(int) $plan->id]);
        $actMeta = $planMeta[(int) $plan->id][$assignment->activity_code] ?? null;
        abort_unless($actMeta, 422, 'Activity metadata could not be resolved from the published plan.');

        $uploadedFiles = $request->file('files');
        if ($uploadedFiles instanceof UploadedFile) {
            $uploadedFiles = [$uploadedFiles];
        }

        foreach ($uploadedFiles as $file) {
            if (! $file instanceof UploadedFile || ! $file->isValid() || ! EvidenceAttachmentController::isAllowedFile($file)) {
                abort(422, 'Only PDF, Word (DOC/DOCX), Excel (XLS/XLSX/CSV) and image (JPG/PNG/WEBP) files are allowed.');
            }
        }

        $defaultLabel = self::parseSourceDocumentOptions($actMeta['source_document'] ?? null)[0] ?? 'Evaluation Source Document';
        $label = trim((string) ($data['document_label'] ?? '')) ?: $defaultLabel;
        $note = trim((string) ($data['note'] ?? '')) ?: null;

        $personFolder = $this->personFolderName($actor);
        $bscFolder = $this->safeSegment($actMeta['balance_scorecard'] ?: 'General', 45);
        $kpaFolder = $this->safeSegment($actMeta['kpa_code'].'_'.$actMeta['kpa_title'], 55);
        $storageDir = 'source-documents/'.$plan->year.'/'.$personFolder.'/'.$bscFolder.'/'.$kpaFolder;

        $created = [];
        DB::transaction(function () use ($uploadedFiles, $storageDir, $plan, $assignment, $task, $actor, $actMeta, $label, $note, &$created): void {
            foreach ($uploadedFiles as $file) {
                $mime = (string) ($file->getMimeType() ?: $file->getClientMimeType() ?: 'application/octet-stream');
                $path = Storage::disk('local')->putFile($storageDir, $file);
                $originalName = mb_substr($file->getClientOriginalName(), 0, 255);

                $id = DB::table('source_documents')->insertGetId([
                    'plan_id' => (int) $plan->id,
                    'department_id' => (int) $assignment->department_id,
                    'year' => (int) $plan->year,
                    'balance_scorecard' => mb_substr((string) ($actMeta['balance_scorecard'] ?: 'General'), 0, 100),
                    'kpa_code' => mb_substr((string) $actMeta['kpa_code'], 0, 64),
                    'kpa_title' => mb_substr((string) $actMeta['kpa_title'], 0, 500),
                    'kpi_code' => mb_substr((string) $actMeta['kpi_code'], 0, 64),
                    'kpi_title' => mb_substr((string) $actMeta['kpi_title'], 0, 1000),
                    'activity_code' => mb_substr((string) $actMeta['activity_code'], 0, 64),
                    'activity_title' => mb_substr((string) $actMeta['activity_title'], 0, 1000),
                    'work_assignment_id' => (int) $assignment->id,
                    'task_id' => $task ? (int) $task->id : null,
                    'owner_user_id' => (int) $actor->id,
                    'uploaded_by' => (int) $actor->id,
                    'document_label' => mb_substr($label, 0, 255),
                    'note' => $note,
                    'original_name' => $originalName,
                    'stored_path' => $path,
                    'mime_type' => mb_substr($mime, 0, 150),
                    'size_bytes' => (int) $file->getSize(),
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);

                $created[] = [
                    'id' => $id,
                    'document_label' => $label,
                    'original_name' => $originalName,
                    'size_bytes' => (int) $file->getSize(),
                    'download_url' => '/api/evaluation-documents/'.$id.'/download',
                ];
            }

            DB::table('admin_activity')->insert([
                'actor_id' => (int) $actor->id,
                'action' => 'source_document.uploaded',
                'subject' => $actMeta['kpa_code'].' / '.$actMeta['activity_code'].' ('.count($created).' file'.(count($created) === 1 ? '' : 's').')',
                'after_data' => json_encode(['label' => $label, 'files' => array_column($created, 'original_name')]),
                'created_at' => now(),
            ]);

            // Notify direct reporting manager(s) so supervisors know new source documents were submitted
            $managers = DB::table('reporting_relationships')
                ->where('user_id', $actor->id)
                ->where('department_id', $assignment->department_id)
                ->pluck('manager_id')
                ->map(fn ($id) => (int) $id)
                ->unique()
                ->filter(fn ($id) => $id !== (int) $actor->id);

            foreach ($managers as $managerId) {
                NotificationController::send(
                    $managerId,
                    'source-doc:'.$created[0]['id'].':'.$managerId,
                    'submission',
                    $actor->name.' uploaded source document: '.$label.' ('.$actMeta['kpa_code'].')',
                    ['workspace' => 'delivery', 'page' => 'documents']
                );
            }
        });

        return response()->json([
            'message' => count($created).' source document'.(count($created) === 1 ? '' : 's').' uploaded.',
            'documents' => $created,
        ], 201);
    }

    /** Authorized single-file download/preview for a source document. */
    public function download(Request $request, int $document): StreamedResponse
    {
        $actor = $request->user();
        abort_unless($actor && $actor->is_active, 403);

        $record = DB::table('source_documents')->find($document);
        abort_unless($record, 404, 'Source document not found.');

        $allowed = $this->canAccessUserDocuments($actor, (int) $record->owner_user_id, (int) $record->department_id)
            || ($record->work_assignment_id && DB::table('assignment_co_owners')->where('work_assignment_id', $record->work_assignment_id)->where('user_id', $actor->id)->exists());
        abort_unless($allowed, 403, 'You are not authorized to access this source document.');
        abort_unless(Storage::disk('local')->exists($record->stored_path), 404, 'Stored document file is unavailable.');

        $safeName = preg_replace('/[^A-Za-z0-9._ -]/', '_', $record->original_name) ?: 'source_document';
        $inlineAllowed = in_array(strtolower((string) $record->mime_type), ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'], true);
        $disposition = ($request->boolean('download') || ! $inlineAllowed) ? 'attachment' : 'inline';

        return Storage::disk('local')->response($record->stored_path, $safeName, [
            'Content-Type' => $record->mime_type,
            'Content-Disposition' => $disposition.'; filename="'.$safeName.'"',
            'X-Content-Type-Options' => 'nosniff',
            'Cache-Control' => 'private, no-store',
        ]);
    }

    /** Delete own uploaded source document (uploader or super_admin). */
    public function destroy(Request $request, int $document): JsonResponse
    {
        $actor = $request->user();
        abort_unless($actor && $actor->is_active, 403);

        $record = DB::table('source_documents')->find($document);
        abort_unless($record, 404, 'Source document not found.');
        abort_unless((int) $record->uploaded_by === (int) $actor->id || $actor->system_role === 'super_admin', 403, 'Only the uploader or system administrator can remove this document.');

        DB::transaction(function () use ($record, $actor): void {
            DB::table('source_documents')->where('id', $record->id)->delete();
            DB::table('admin_activity')->insert([
                'actor_id' => (int) $actor->id,
                'action' => 'source_document.deleted',
                'subject' => $record->kpa_code.' — '.$record->original_name,
                'before_data' => json_encode(['id' => $record->id, 'document_label' => $record->document_label, 'original_name' => $record->original_name]),
                'created_at' => now(),
            ]);
        });

        if (Storage::disk('local')->exists($record->stored_path)) {
            Storage::disk('local')->delete($record->stored_path);
        }

        return response()->json(['message' => 'Source document removed.']);
    }

    /**
     * One-Click Structured ZIP Folder Download for a single person:
     * {EPF}_{Name}/{Balance_Scorecard}/{KPA}/{file} + Document_Index.csv
     */
    public function exportPersonZip(Request $request, int $owner, int $year): BinaryFileResponse|JsonResponse
    {
        $actor = $request->user();
        abort_unless($actor && $actor->is_active, 403);
        abort_unless($year >= 2000 && $year <= 2100, 422, 'Choose a valid performance year.');

        $person = DB::table('users')->where('id', $owner)->where('is_active', true)->first(['id', 'name', 'employee_number']);
        abort_unless($person, 404, 'Active employee not found.');
        abort_unless($this->canAccessUserDocuments($actor, $owner), 403, 'You are not authorized to export this person’s documents.');

        $documents = $this->collectUnifiedDocuments([$owner], $year, $actor)
            ->filter(fn (array $doc) => $this->canAccessUserDocuments($actor, $owner, isset($doc['department_id']) ? (int) $doc['department_id'] : null))
            ->values();
        if ($documents->isEmpty()) {
            return response()->json(['message' => 'No evaluation documents or proof files have been uploaded for '.$person->name.' in '.$year.'.'], 422);
        }

        $zipName = $this->personFolderName($person).'_'.$year.'_Evaluation_Documents.zip';

        return $this->streamStructuredZip($documents, $zipName);
    }

    /**
     * One-Click Structured ZIP Folder Download for the actor's reporting team / department:
     * Contains one top-level folder per person: {EPF}_{Name}/{Balance_Scorecard}/{KPA}/{file} + Document_Index.csv
     */
    public function exportTeamZip(Request $request, int $year): BinaryFileResponse|JsonResponse
    {
        $actor = $request->user();
        abort_unless($actor && $actor->is_active, 403);
        abort_unless($year >= 2000 && $year <= 2100, 422, 'Choose a valid performance year.');

        $deptFilter = $request->query('department_id') ? (int) $request->query('department_id') : null;
        [$visibleUserIds, , $departments] = $this->visibleScope($actor, $deptFilter);

        $documents = $this->collectUnifiedDocuments($visibleUserIds, $year, $actor, $deptFilter);
        if ($documents->isEmpty()) {
            return response()->json(['message' => 'No evaluation documents or proof files have been uploaded in this scope for '.$year.'.'], 422);
        }

        $scopeLabel = 'Team';
        if ($deptFilter !== null) {
            $dept = collect($departments)->firstWhere('id', $deptFilter);
            $scopeLabel = $dept ? $this->safeSegment($dept->name, 40) : 'Department_'.$deptFilter;
        } elseif ($actor->system_role === 'md') {
            $scopeLabel = 'CPSTL_Organization';
        } else {
            $scopeLabel = $this->personFolderName($actor).'_Team';
        }

        $zipName = $scopeLabel.'_'.$year.'_Evaluation_Documents.zip';

        return $this->streamStructuredZip($documents, $zipName);
    }

    /** Build and stream a structured ZIP archive using storage/app/private/tmp (safe on Windows & Linux). */
    private function streamStructuredZip(Collection $documents, string $downloadFilename): BinaryFileResponse|JsonResponse
    {
        $tmpDir = storage_path('app/private/tmp');
        File::ensureDirectoryExists($tmpDir, 0700, true);
        $tmpZip = $tmpDir.'/eval_docs_'.now()->format('Ymd_His').'_'.Str::random(8).'.zip';

        $zip = new ZipArchive;
        if ($zip->open($tmpZip, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
            abort(500, 'Could not initialize ZIP archive.');
        }

        $usedPaths = [];
        $csvHandle = fopen('php://temp', 'r+');
        fwrite($csvHandle, "\xEF\xBB\xBF");
        fputcsv($csvHandle, [
            'EPF', 'Employee Name', 'Department', 'Balance Scorecard', 'KPA Code', 'KPA Title',
            'KPI Code', 'Activity', 'Source Type', 'Document Label', 'Original File Name',
            'Size (KB)', 'Uploaded By', 'Uploaded At', 'ZIP Folder Path',
        ], ',', '"', '');

        $addedFiles = 0;
        foreach ($documents as $doc) {
            $storedPath = $doc['stored_path'] ?? '';
            if ($storedPath === '' || ! Storage::disk('local')->exists($storedPath)) {
                continue;
            }
            $absPath = Storage::disk('local')->path($storedPath);

            // Exact folder structure requested: {EPF}_{Name}/{Balance_Scorecard}/{KPA}/{file}
            $personDir = $this->personFolderName((object) [
                'id' => $doc['owner_user_id'],
                'employee_number' => $doc['owner_epf'],
                'name' => $doc['owner_name'],
            ]);
            $bscDir = $this->safeSegment($doc['balance_scorecard'] ?: 'General', 45);
            $kpaDir = $this->safeSegment(trim($doc['kpa_code'].' '.$doc['kpa_title']), 55);
            $fileName = $this->safeFilename($doc['original_name'] ?: 'document');

            $zipPath = $personDir.'/'.$bscDir.'/'.$kpaDir.'/'.$fileName;
            $zipPath = $this->deduplicateZipPath($zipPath, $usedPaths);
            $usedPaths[strtolower($zipPath)] = true;

            $zip->addFile($absPath, $zipPath);
            $addedFiles++;

            $csvSafe = fn ($val): string => preg_match('/^[=+\-@\t\r]/', (string) $val) ? "'".(string) $val : (string) $val;
            fputcsv($csvHandle, [
                $csvSafe($doc['owner_epf'] ?? ''),
                $csvSafe($doc['owner_name'] ?? ''),
                $csvSafe($doc['department_name'] ?? ''),
                $csvSafe($doc['balance_scorecard'] ?? ''),
                $csvSafe($doc['kpa_code'] ?? ''),
                $csvSafe($doc['kpa_title'] ?? ''),
                $csvSafe($doc['kpi_code'] ?? ''),
                $csvSafe($doc['activity_title'] ?? ''),
                $doc['source_kind'] === 'submission_proof' ? 'Task Submission Proof' : 'Source Document',
                $csvSafe($doc['document_label'] ?? ''),
                $csvSafe($doc['original_name'] ?? ''),
                max(1, (int) round(((int) ($doc['size_bytes'] ?? 0)) / 1024)),
                $csvSafe($doc['uploaded_by_name'] ?? ''),
                (string) ($doc['created_at'] ?? ''),
                $csvSafe($zipPath),
            ], ',', '"', '');
        }

        if ($addedFiles === 0) {
            fclose($csvHandle);
            $zip->close();
            @unlink($tmpZip);

            return response()->json(['message' => 'Stored document files were not found on disk for this selection.'], 404);
        }

        rewind($csvHandle);
        $csvContent = stream_get_contents($csvHandle);
        fclose($csvHandle);
        $zip->addFromString('Document_Index.csv', $csvContent);
        $zip->close();

        return response()->download($tmpZip, $downloadFilename, [
            'Content-Type' => 'application/zip',
            'X-Content-Type-Options' => 'nosniff',
            'Cache-Control' => 'private, no-store',
        ])->deleteFileAfterSend(true);
    }

    /** Compute all user IDs, relationship labels, and departments visible to $actor. */
    private function visibleScope(object $actor, ?int $deptFilter = null): array
    {
        $role = $actor->system_role;
        $relationshipMap = [(int) $actor->id => 'self'];

        if (in_array($role, ['super_admin', 'md'], true)) {
            $departments = DB::table('departments')->where('is_active', true)->orderBy('name')->get(['id', 'name', 'code'])->all();
            $query = DB::table('department_memberships as m')
                ->join('users as u', 'u.id', '=', 'm.user_id')
                ->where('u.is_active', true);
            if ($deptFilter !== null) {
                $query->where('m.department_id', $deptFilter);
            }
            $ids = $query->distinct()->pluck('u.id')->map(fn ($id) => (int) $id)->all();

            return [$ids, $relationshipMap, $departments];
        }

        if ($role === 'plan_editor') {
            $deptIds = RequirePlanningAccess::departmentIds($actor)->all();
            if ($deptFilter !== null) {
                abort_unless(in_array($deptFilter, $deptIds, true), 403, 'Department is outside your planning scope.');
                $scopedDeptIds = [$deptFilter];
            } else {
                $scopedDeptIds = $deptIds;
            }
            $departments = $deptIds === [] ? [] : DB::table('departments')->whereIn('id', $deptIds)->where('is_active', true)->orderBy('name')->get(['id', 'name', 'code'])->all();
            $ids = $scopedDeptIds === [] ? [] : DB::table('department_memberships as m')
                ->join('users as u', 'u.id', '=', 'm.user_id')
                ->whereIn('m.department_id', $scopedDeptIds)
                ->where('u.is_active', true)
                ->distinct()->pluck('u.id')->map(fn ($id) => (int) $id)->all();

            return [$ids, $relationshipMap, $departments];
        }

        // Member: self + subordinates via reporting_relationships + all members of departments where actor is HOF
        $subRoles = $this->subordinateRoles((int) $actor->id);
        foreach ($subRoles as $uid => $rel) {
            $relationshipMap[$uid] = $rel;
        }
        $ids = [(int) $actor->id, ...array_keys($subRoles)];

        $hofDeptIds = DB::table('department_memberships as m')
            ->join('departments as d', 'd.id', '=', 'm.department_id')
            ->where('m.user_id', $actor->id)
            ->where('m.responsibility', 'hof')
            ->where('d.is_active', true)
            ->pluck('m.department_id')
            ->map(fn ($id) => (int) $id)
            ->all();

        if ($hofDeptIds !== []) {
            $deptMembers = DB::table('department_memberships as m')
                ->join('users as u', 'u.id', '=', 'm.user_id')
                ->whereIn('m.department_id', $hofDeptIds)
                ->where('u.is_active', true)
                ->distinct()->pluck('u.id')->map(fn ($id) => (int) $id)->all();
            foreach ($deptMembers as $uid) {
                if (! isset($relationshipMap[$uid])) {
                    $relationshipMap[$uid] = 'team_member';
                }
            }
            $ids = array_values(array_unique([...$ids, ...$deptMembers]));
        }

        $actorDeptIds = DB::table('department_memberships as m')
            ->join('departments as d', 'd.id', '=', 'm.department_id')
            ->whereIn('m.user_id', $ids)
            ->where('d.is_active', true)
            ->distinct()->pluck('d.id')->map(fn ($id) => (int) $id)->all();

        $departments = $actorDeptIds === [] ? [] : DB::table('departments')->whereIn('id', $actorDeptIds)->where('is_active', true)->orderBy('name')->get(['id', 'name', 'code'])->all();

        if ($deptFilter !== null) {
            abort_unless(in_array($deptFilter, $actorDeptIds, true), 403, 'Department is outside your scope.');
            $inDept = DB::table('department_memberships')->where('department_id', $deptFilter)->whereIn('user_id', $ids)->pluck('user_id')->map(fn ($id) => (int) $id)->all();
            $ids = array_values(array_unique($inDept));
        }

        return [array_values(array_unique($ids)), $relationshipMap, $departments];
    }

    /** Combine dedicated source_documents AND task_submission evidence_attachments into one unified list. */
    private function collectUnifiedDocuments(array $ownerIds, int $year, object $actor, ?int $deptFilter = null): Collection
    {
        if ($ownerIds === []) {
            return collect();
        }

        // 1. Dedicated source_documents
        $srcQuery = DB::table('source_documents as sd')
            ->join('users as o', 'o.id', '=', 'sd.owner_user_id')
            ->join('users as u', 'u.id', '=', 'sd.uploaded_by')
            ->join('departments as d', 'd.id', '=', 'sd.department_id')
            ->whereIn('sd.owner_user_id', $ownerIds)
            ->where('sd.year', $year);
        if ($deptFilter !== null) {
            $srcQuery->where('sd.department_id', $deptFilter);
        }
        $sourceRows = $srcQuery->orderByDesc('sd.id')->get([
            'sd.*',
            'o.name as owner_name', 'o.employee_number as owner_epf',
            'u.name as uploaded_by_name',
            'd.name as department_name',
        ]);

        $unified = collect();
        foreach ($sourceRows as $row) {
            $unified->push([
                'uid' => 'src:'.$row->id,
                'id' => (int) $row->id,
                'source_kind' => 'source_document',
                'plan_id' => (int) $row->plan_id,
                'department_id' => (int) $row->department_id,
                'department_name' => $row->department_name,
                'year' => (int) $row->year,
                'balance_scorecard' => $row->balance_scorecard ?: 'General',
                'kpa_code' => $row->kpa_code,
                'kpa_title' => $row->kpa_title,
                'kpi_code' => $row->kpi_code,
                'kpi_title' => $row->kpi_title,
                'activity_code' => $row->activity_code,
                'activity_title' => $row->activity_title,
                'work_assignment_id' => $row->work_assignment_id ? (int) $row->work_assignment_id : null,
                'task_id' => $row->task_id ? (int) $row->task_id : null,
                'owner_user_id' => (int) $row->owner_user_id,
                'owner_name' => $row->owner_name,
                'owner_epf' => $row->owner_epf,
                'uploaded_by' => (int) $row->uploaded_by,
                'uploaded_by_name' => $row->uploaded_by_name,
                'document_label' => $row->document_label,
                'note' => $row->note,
                'original_name' => $row->original_name,
                'stored_path' => $row->stored_path,
                'mime_type' => $row->mime_type,
                'size_bytes' => (int) $row->size_bytes,
                'created_at' => $row->created_at,
                'download_url' => '/api/evaluation-documents/'.$row->id.'/download',
                'can_delete' => (int) $row->uploaded_by === (int) $actor->id || $actor->system_role === 'super_admin',
            ]);
        }

        // 2. Task Submission evidence attachments (automatically included!)
        $subQuery = DB::table('evidence_attachments as e')
            ->join('task_submissions as s', function ($join): void {
                $join->on('s.id', '=', 'e.attachable_id')->where('e.attachable_type', 'task_submission');
            })
            ->join('delivery_tasks as t', 't.id', '=', 's.task_id')
            ->join('work_assignments as wa', 'wa.id', '=', 't.assignment_id')
            ->join('performance_plans as p', 'p.id', '=', 'wa.plan_id')
            ->join('departments as d', 'd.id', '=', 'wa.department_id')
            ->join('users as o', 'o.id', '=', 'e.uploaded_by')
            ->whereIn('e.uploaded_by', $ownerIds)
            ->where('p.year', $year);
        if ($deptFilter !== null) {
            $subQuery->where('wa.department_id', $deptFilter);
        }
        $subRows = $subQuery->orderByDesc('e.id')->get([
            'e.id', 'e.uploaded_by', 'e.original_name', 'e.stored_path', 'e.mime_type', 'e.size_bytes', 'e.created_at',
            's.decision', 's.evidence',
            't.id as task_id', 't.title as task_title',
            'wa.id as work_assignment_id', 'wa.plan_id', 'wa.department_id', 'wa.activity_code',
            'p.year', 'd.name as department_name',
            'o.name as owner_name', 'o.employee_number as owner_epf',
        ]);

        if ($subRows->isNotEmpty()) {
            $planMeta = $this->loadPlanActivityLookup($subRows->pluck('plan_id')->map(fn ($id) => (int) $id)->unique()->values()->all());
            foreach ($subRows as $row) {
                $act = $planMeta[(int) $row->plan_id][$row->activity_code] ?? null;
                $unified->push([
                    'uid' => 'att:'.$row->id,
                    'id' => (int) $row->id,
                    'source_kind' => 'submission_proof',
                    'plan_id' => (int) $row->plan_id,
                    'department_id' => (int) $row->department_id,
                    'department_name' => $row->department_name,
                    'year' => (int) $row->year,
                    'balance_scorecard' => $act['balance_scorecard'] ?? 'General',
                    'kpa_code' => $act['kpa_code'] ?? 'KPA',
                    'kpa_title' => $act['kpa_title'] ?? 'Assigned KPA',
                    'kpi_code' => $act['kpi_code'] ?? 'KPI',
                    'kpi_title' => $act['kpi_title'] ?? 'Assigned KPI',
                    'activity_code' => $row->activity_code,
                    'activity_title' => $act['activity_title'] ?? $row->task_title,
                    'work_assignment_id' => (int) $row->work_assignment_id,
                    'task_id' => (int) $row->task_id,
                    'owner_user_id' => (int) $row->uploaded_by,
                    'owner_name' => $row->owner_name,
                    'owner_epf' => $row->owner_epf,
                    'uploaded_by' => (int) $row->uploaded_by,
                    'uploaded_by_name' => $row->owner_name,
                    'document_label' => 'Task submission proof ('.($row->decision ?: 'pending').')',
                    'note' => mb_substr((string) ($row->evidence ?? ''), 0, 200) ?: null,
                    'original_name' => $row->original_name,
                    'stored_path' => $row->stored_path,
                    'mime_type' => $row->mime_type,
                    'size_bytes' => (int) $row->size_bytes,
                    'created_at' => $row->created_at,
                    'download_url' => '/api/attachments/'.$row->id,
                    'can_delete' => false,
                ]);
            }
        }

        return $unified->sortByDesc('created_at')->values();
    }

    /** Check whether $actor is assigned to (or owns/co-owns) $assignment so they can upload source documents. */
    private function canUploadToAssignment(object $actor, object $assignment): bool
    {
        if (! $actor->is_active || $actor->system_role !== 'member') {
            return false;
        }
        $uid = (int) $actor->id;
        if ((int) $assignment->owner_id === $uid || (int) $assignment->assignee_id === $uid) {
            return true;
        }
        if (DB::table('assignment_co_owners')->where('work_assignment_id', $assignment->id)->where('user_id', $uid)->exists()) {
            return true;
        }
        if (DB::table('delivery_tasks')->where('assignment_id', $assignment->id)->where('is_active', true)->where('assignee_id', $uid)->exists()) {
            return true;
        }

        return false;
    }

    /** Build the list of active activities for $userId in $year so they can upload from the Evaluation Documents tab. */
    private function uploadableActivitiesForUser(int $userId, int $year): array
    {
        $coAsgnIds = DB::table('assignment_co_owners')->where('user_id', $userId)->pluck('work_assignment_id')->map(fn ($id) => (int) $id)->all();
        $taskRows = DB::table('delivery_tasks')->where('is_active', true)->where('assignee_id', $userId)->get(['id', 'assignment_id']);
        $taskAsgnIds = $taskRows->pluck('assignment_id')->map(fn ($id) => (int) $id)->all();
        $taskByAsgn = $taskRows->keyBy('assignment_id');

        $assignments = DB::table('work_assignments as wa')
            ->join('performance_plans as p', 'p.id', '=', 'wa.plan_id')
            ->where('p.year', $year)
            ->where(function ($q) use ($userId, $coAsgnIds, $taskAsgnIds): void {
                $q->where('wa.owner_id', $userId)
                    ->orWhere('wa.assignee_id', $userId)
                    ->when($coAsgnIds !== [], fn ($inner) => $inner->orWhereIn('wa.id', $coAsgnIds))
                    ->when($taskAsgnIds !== [], fn ($inner) => $inner->orWhereIn('wa.id', $taskAsgnIds));
            })
            ->orderBy('wa.id')
            ->get(['wa.id', 'wa.plan_id', 'wa.department_id', 'wa.activity_code', 'p.year']);

        if ($assignments->isEmpty()) {
            return [];
        }

        $planMeta = $this->loadPlanActivityLookup($assignments->pluck('plan_id')->map(fn ($id) => (int) $id)->unique()->values()->all());
        $result = [];
        foreach ($assignments as $asgn) {
            $act = $planMeta[(int) $asgn->plan_id][$asgn->activity_code] ?? null;
            if (! $act) {
                continue;
            }
            $result[] = [
                'work_assignment_id' => (int) $asgn->id,
                'task_id' => $taskByAsgn->has($asgn->id) ? (int) $taskByAsgn->get($asgn->id)->id : null,
                'year' => (int) $asgn->year,
                'department_id' => (int) $asgn->department_id,
                'balance_scorecard' => $act['balance_scorecard'],
                'kpa_code' => $act['kpa_code'],
                'kpa_title' => $act['kpa_title'],
                'kpi_code' => $act['kpi_code'],
                'kpi_title' => $act['kpi_title'],
                'activity_code' => $act['activity_code'],
                'activity_title' => $act['activity_title'],
                'execution_mode' => $act['execution_mode'],
                'source_document' => $act['source_document'],
                'source_document_options' => self::parseSourceDocumentOptions($act['source_document']),
            ];
        }

        return $result;
    }

    /** Load published plan snapshot metadata indexed by [plan_id][activity_code]. */
    private function loadPlanActivityLookup(array $planIds): array
    {
        if ($planIds === []) {
            return [];
        }
        $plans = DB::table('performance_plans')->whereIn('id', $planIds)->get(['id', 'published_revision', 'revision'])->keyBy('id');
        $lookup = [];
        foreach ($plans as $plan) {
            $cacheKey = 'src-doc-plan-meta:'.$plan->id.':'.($plan->published_revision ?? $plan->revision);
            $lookup[(int) $plan->id] = WorkReadCache::remember($cacheKey, function () use ($plan): array {
                $snapshot = DB::table('performance_plan_versions')
                    ->where('plan_id', $plan->id)
                    ->where('version', $plan->published_revision ?? $plan->revision)
                    ->value('snapshot');
                $doc = json_decode($snapshot ?? '{}', true);
                $byActivity = [];
                foreach ($doc['kpas'] ?? [] as $kpa) {
                    $bsc = trim((string) ($kpa['category'] ?? '')) ?: 'General';
                    foreach ($kpa['kpis'] ?? [] as $kpi) {
                        foreach ($kpi['activities'] ?? [] as $act) {
                            $byActivity[$act['code']] = [
                                'balance_scorecard' => $bsc,
                                'kpa_code' => (string) $kpa['code'],
                                'kpa_title' => (string) $kpa['title'],
                                'kpi_code' => (string) $kpi['code'],
                                'kpi_title' => (string) $kpi['title'],
                                'activity_code' => (string) $act['code'],
                                'activity_title' => (string) $act['title'],
                                'execution_mode' => (string) ($act['execution_mode'] ?? 'delivery'),
                                'source_document' => $kpi['source_document'] ?? null,
                            ];
                        }
                    }
                }

                return $byActivity;
            });
        }

        return $lookup;
    }

    /** Parse numbered multiline Source Document for Evaluation text into selectable label options. */
    public static function parseSourceDocumentOptions(?string $raw): array
    {
        if (! $raw || trim($raw) === '') {
            return [];
        }
        $lines = preg_split('/\R+/', trim($raw));
        $options = [];
        foreach ($lines as $line) {
            $clean = trim(preg_replace('/^\s*\d+[.)]?\s*/u', '', trim($line)));
            $clean = rtrim($clean, ',; ');
            if ($clean !== '') {
                $options[] = mb_substr($clean, 0, 200);
            }
        }

        return array_values(array_unique($options));
    }

    private function personFolderName(object $person): string
    {
        $epf = trim((string) ($person->employee_number ?? ''));
        $prefix = $epf !== '' ? $epf : 'USER_'.$person->id;

        return $this->safeSegment($prefix.'_'.($person->name ?? 'Employee'), 50);
    }

    private function safeSegment(string $text, int $maxLen = 50): string
    {
        $clean = preg_replace('/[^A-Za-z0-9._-]+/', '_', trim($text));
        $clean = trim(preg_replace('/_+/', '_', (string) $clean), '._-');
        if ($clean === '') {
            return 'Item';
        }

        return mb_substr($clean, 0, $maxLen);
    }

    private function safeFilename(string $filename): string
    {
        $ext = pathinfo($filename, PATHINFO_EXTENSION);
        $base = pathinfo($filename, PATHINFO_FILENAME);
        $safeBase = $this->safeSegment($base ?: 'document', 70);
        $safeExt = preg_replace('/[^A-Za-z0-9]/', '', (string) $ext);

        return $safeExt !== '' ? $safeBase.'.'.$safeExt : $safeBase;
    }

    private function deduplicateZipPath(string $zipPath, array $usedPaths): string
    {
        if (! isset($usedPaths[strtolower($zipPath)])) {
            return $zipPath;
        }
        $dir = dirname($zipPath);
        $ext = pathinfo($zipPath, PATHINFO_EXTENSION);
        $base = pathinfo($zipPath, PATHINFO_FILENAME);
        $counter = 2;
        do {
            $candidate = $dir.'/'.$base.'_('.$counter.')'.($ext !== '' ? '.'.$ext : '');
            $counter++;
        } while (isset($usedPaths[strtolower($candidate)]));

        return $candidate;
    }
}
