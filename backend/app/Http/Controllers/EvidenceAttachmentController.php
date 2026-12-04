<?php

namespace App\Http\Controllers;

use App\Http\Middleware\RequirePlanningAccess;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\StreamedResponse;

class EvidenceAttachmentController extends Controller
{
    public const ALLOWED_EXTENSIONS = [
        'pdf', 'doc', 'docx', 'xls', 'xlsx', 'csv', 'jpg', 'jpeg', 'png', 'webp',
    ];

    public const ALLOWED_MIMES = [
        'application/pdf',
        'image/jpeg',
        'image/png',
        'image/webp',
        'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.ms-excel',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'text/csv',
        'text/plain',
        'application/csv',
        'application/vnd.ms-office',
        'application/zip',
        'application/x-zip-compressed',
        'application/octet-stream',
    ];

    public static function validateRequest(Request $request, string $field = 'attachments'): void
    {
        if (! $request->hasFile($field)) {
            return;
        }
        $request->validate([
            $field => ['array', 'max:5'],
            $field.'.*' => ['file', 'max:15360', 'extensions:'.implode(',', self::ALLOWED_EXTENSIONS)],
        ]);
    }

    public static function isAllowedFile(UploadedFile $file): bool
    {
        $ext = strtolower((string) $file->getClientOriginalExtension());
        if (! in_array($ext, self::ALLOWED_EXTENSIONS, true)) {
            return false;
        }
        $mime = strtolower((string) ($file->getMimeType() ?: $file->getClientMimeType() ?: 'application/octet-stream'));

        return in_array($mime, self::ALLOWED_MIMES, true);
    }

    public static function storeFiles(Request $request, string $type, int $attachableId, string $field = 'attachments'): array
    {
        if (! $request->hasFile($field)) {
            return [];
        }
        $files = $request->file($field);
        if ($files instanceof UploadedFile) {
            $files = [$files];
        }
        $stored = [];
        foreach ($files as $file) {
            if (! $file instanceof UploadedFile || ! $file->isValid()) {
                continue;
            }
            if (! self::isAllowedFile($file)) {
                abort(422, 'Only PDF, Word (DOC/DOCX), Excel (XLS/XLSX/CSV) and image (JPG/PNG/WEBP) files are allowed.');
            }
            $mime = (string) ($file->getMimeType() ?: $file->getClientMimeType() ?: 'application/octet-stream');
            $path = Storage::disk('local')->putFile('evidence/'.now('Asia/Colombo')->format('Y/m'), $file);
            $id = DB::table('evidence_attachments')->insertGetId([
                'attachable_type' => $type,
                'attachable_id' => $attachableId,
                'uploaded_by' => $request->user()->id,
                'original_name' => mb_substr($file->getClientOriginalName(), 0, 255),
                'stored_path' => $path,
                'mime_type' => $mime,
                'size_bytes' => (int) $file->getSize(),
                'created_at' => now(),
            ]);
            $stored[] = [
                'id' => $id,
                'original_name' => mb_substr($file->getClientOriginalName(), 0, 255),
                'mime_type' => $mime,
                'size_bytes' => (int) $file->getSize(),
                'url' => '/api/attachments/'.$id,
            ];
        }

        return $stored;
    }

    public static function forItems(string $type, array $ids): array
    {
        if ($ids === []) {
            return [];
        }
        $rows = DB::table('evidence_attachments')
            ->where('attachable_type', $type)
            ->whereIn('attachable_id', $ids)
            ->orderBy('id')
            ->get();

        $grouped = [];
        foreach ($rows as $row) {
            $grouped[(int) $row->attachable_id][] = [
                'id' => (int) $row->id,
                'original_name' => $row->original_name,
                'mime_type' => $row->mime_type,
                'size_bytes' => (int) $row->size_bytes,
                'url' => '/api/attachments/'.$row->id,
                'created_at' => $row->created_at,
            ];
        }

        return $grouped;
    }

    public function download(Request $request, int $attachment): StreamedResponse
    {
        $user = $request->user();
        abort_unless($user && $user->is_active, 403);
        $record = DB::table('evidence_attachments')->find($attachment);
        abort_unless($record, 404, 'Attachment not found.');
        $this->authorizeAttachment($user, $record);
        abort_unless(Storage::disk('local')->exists($record->stored_path), 404, 'Stored file is unavailable.');

        $safeName = preg_replace('/[^A-Za-z0-9._ -]/', '_', $record->original_name) ?: 'evidence';
        $inlineAllowed = in_array(strtolower((string) $record->mime_type), ['image/jpeg', 'image/png', 'image/webp'], true);
        $disposition = ($request->boolean('download') || ! $inlineAllowed) ? 'attachment' : 'inline';

        return Storage::disk('local')->response($record->stored_path, $safeName, [
            'Content-Type' => $record->mime_type,
            'Content-Disposition' => $disposition.'; filename="'.$safeName.'"',
            'X-Content-Type-Options' => 'nosniff',
            'Cache-Control' => 'private, no-store',
        ]);
    }

    private function authorizeAttachment(object $user, object $record): void
    {
        if (in_array($user->system_role, ['super_admin', 'md'], true) || (int) $record->uploaded_by === (int) $user->id) {
            return;
        }

        $departmentId = null;
        if ($record->attachable_type === 'task_submission') {
            $row = DB::table('task_submissions as s')
                ->join('delivery_tasks as t', 't.id', '=', 's.task_id')
                ->join('work_assignments as a', 'a.id', '=', 't.assignment_id')
                ->where('s.id', $record->attachable_id)
                ->first(['t.assignment_id', 't.assignee_id', 't.reviewer_id', 't.manager_id', 'a.owner_id', 'a.assignee_id as assignment_assignee', 'a.department_id']);
            abort_unless($row, 404);
            if (in_array((int) $user->id, [(int) $row->assignee_id, (int) $row->reviewer_id, (int) $row->manager_id, (int) $row->owner_id, (int) $row->assignment_assignee], true)) {
                return;
            }
            if (DB::table('assignment_co_owners')->where('work_assignment_id', $row->assignment_id)->where('user_id', $user->id)->exists()) {
                return;
            }
            $departmentId = (int) $row->department_id;
        } elseif ($record->attachable_type === 'monthly_kpi_submission') {
            $row = DB::table('monthly_kpi_submissions as s')
                ->join('performance_plans as p', 'p.id', '=', 's.plan_id')
                ->where('s.id', $record->attachable_id)
                ->first(['s.submitted_by', 's.reviewed_by', 'p.owner_id', 's.plan_id', 's.kpi_code']);
            abort_unless($row, 404);
            if (in_array((int) $user->id, [(int) $row->submitted_by, (int) $row->reviewed_by, (int) $row->owner_id], true)) {
                return;
            }
            $departmentId = (int) DB::table('performance_plan_items')->where('plan_id', $row->plan_id)->where('code', $row->kpi_code)->value('department_id');
        } elseif ($record->attachable_type === 'service_incident') {
            $row = DB::table('service_incidents')->find($record->attachable_id);
            abort_unless($row, 404);
            if (in_array((int) $user->id, [(int) $row->reported_by, (int) $row->responsible_user_id, (int) $row->resolved_by, (int) $row->decided_by], true)) {
                return;
            }
            if ($row->kind === 'deduction') {
                $targetTask = $row->target_task_id ? DB::table('delivery_tasks')->find($row->target_task_id) : null;
                if ($targetTask && (int) $targetTask->assignee_id === (int) $user->id) {
                    return;
                }
                $targetUid = (int) ($targetTask?->assignee_id ?? $row->responsible_user_id ?? 0);
                if ($targetUid > 0 && SourceDocumentController::isAboveInHierarchy((int) $user->id, $targetUid, (int) $row->responsible_department_id)) {
                    return;
                }
                $departmentId = (int) $row->responsible_department_id;
            } else {
                $involved = DB::table('department_memberships')
                    ->where('user_id', $user->id)
                    ->whereIn('department_id', [(int) $row->affected_department_id, (int) $row->responsible_department_id])
                    ->exists();
                if ($involved) {
                    return;
                }
                $departmentId = (int) $row->responsible_department_id;
            }
        }

        if ($departmentId) {
            if (RequirePlanningAccess::canEdit($user) && RequirePlanningAccess::departmentIds($user)->contains($departmentId)) {
                return;
            }
            $isDeptHof = DB::table('department_memberships')
                ->where('user_id', $user->id)
                ->where('department_id', $departmentId)
                ->where('responsibility', 'hof')
                ->exists();
            if ($isDeptHof) {
                return;
            }
        }

        // Allow any direct or indirect manager above the uploader within the same department
        if (SourceDocumentController::isAboveInHierarchy((int) $user->id, (int) $record->uploaded_by, $departmentId)) {
            return;
        }

        abort(403, 'You are not authorized to view this evidence file.');
    }
}
