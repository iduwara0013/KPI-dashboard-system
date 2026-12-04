<?php

namespace App\Http\Controllers;

use App\Http\Middleware\RequireAdminAccess;
use App\Models\User;
use App\Support\UserAccessMatrix;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class AdminController extends Controller
{
    public function workspace(Request $request): JsonResponse
    {
        $actor = $request->user();
        $isSuperAdmin = RequireAdminAccess::isSuperAdmin($actor);
        $managedDeptIds = RequireAdminAccess::managedDepartmentIds($actor);

        $departments = DB::table('departments')->orderBy('name')->get()->map(function ($department) {
            $department->is_active = (bool) $department->is_active;

            return $department;
        });

        $allMemberRows = DB::table('department_memberships as m')
            ->join('users as u', 'u.id', '=', 'm.user_id')
            ->where('u.is_active', true)
            ->whereNotIn('u.system_role', ['md', 'dept_admin'])
            ->get(['m.department_id', 'm.responsibility', 'm.responsibility_title', 'u.id', 'u.name', 'u.designation', 'u.system_role', 'u.avatar_path']);

        $departmentSummaries = [];
        foreach ($departments as $department) {
            $rows = $allMemberRows->where('department_id', $department->id);
            $heads = $rows
                ->filter(fn ($row) => $row->responsibility === 'hof' && $row->system_role === 'member')
                ->map(fn ($row) => [
                    'id' => (int) $row->id,
                    'name' => $row->name,
                    'title' => $row->responsibility_title ?: ($row->designation ?: 'HOF'),
                    'avatar_url' => ProfilePhotoController::url((int) $row->id, $row->avatar_path),
                ])
                ->values()
                ->all();
            $departmentSummaries[(int) $department->id] = [
                'member_count' => $rows->count(),
                'heads' => $heads,
            ];
        }

        $userColumns = ['id', 'name', 'email', 'employee_number', 'designation', 'grade', 'contact', 'personnel_area', 'source_function', 'system_role', 'is_active', 'must_change_password', 'email_verified_at', 'password_changed_at', 'avatar_path', 'created_at', 'updated_at'];

        if ($isSuperAdmin) {
            $users = DB::table('users')->orderBy('name')->get($userColumns);
            $memberships = DB::table('department_memberships')->get();
            $reporting = DB::table('reporting_relationships')->get();
            $activity = DB::table('admin_activity')
                ->leftJoin('users', 'users.id', '=', 'admin_activity.actor_id')
                ->select('admin_activity.id', 'admin_activity.action', 'admin_activity.subject', 'admin_activity.created_at', 'users.name as actor_name')
                ->orderByDesc('admin_activity.id')->limit(60)->get();
        } else {
            $deptMemberships = DB::table('department_memberships')->whereIn('department_id', $managedDeptIds)->get();
            $scopedUserIds = $deptMemberships->pluck('user_id')->map(fn ($id) => (int) $id)->push((int) $actor->id)->unique()->values()->all();
            $users = DB::table('users')
                ->whereIn('id', $scopedUserIds)
                ->where(fn ($query) => $query->whereIn('system_role', ['member', 'plan_editor'])->orWhere('id', $actor->id))
                ->orderBy('name')
                ->get($userColumns);
            $allowedUserIds = $users->pluck('id')->map(fn ($id) => (int) $id)->all();
            $memberships = $deptMemberships->filter(fn ($m) => in_array((int) $m->user_id, $allowedUserIds, true))->values();
            $reporting = DB::table('reporting_relationships')->whereIn('department_id', $managedDeptIds)->get();
            $activity = DB::table('admin_activity')
                ->leftJoin('users', 'users.id', '=', 'admin_activity.actor_id')
                ->where('admin_activity.actor_id', $actor->id)
                ->select('admin_activity.id', 'admin_activity.action', 'admin_activity.subject', 'admin_activity.created_at', 'users.name as actor_name')
                ->orderByDesc('admin_activity.id')->limit(60)->get();
        }

        $users = $users->map(function ($u) {
            $u->is_active = (bool) $u->is_active;
            $u->must_change_password = (bool) $u->must_change_password;
            $u->avatar_url = ProfilePhotoController::url((int) $u->id, $u->avatar_path ?? null);
            unset($u->avatar_path);

            return $u;
        });

        $accessMatrix = UserAccessMatrix::resolveBatch($users, $memberships, $departments);

        return response()->json([
            'is_super_admin' => $isSuperAdmin,
            'managed_department_ids' => $managedDeptIds,
            'department_summaries' => $departmentSummaries,
            'access_matrix' => $accessMatrix,
            'users' => $users,
            'departments' => $departments,
            'memberships' => $memberships,
            'reporting' => $reporting,
            'activity' => $activity,
        ]);
    }

    public function activity(Request $request): JsonResponse
    {
        $actor = $request->user();
        $isSuperAdmin = RequireAdminAccess::isSuperAdmin($actor);

        $data = $request->validate([
            'range' => ['nullable', Rule::in(['all', 'today', '7d', '30d', '90d', 'custom'])],
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d'],
            'q' => ['nullable', 'string', 'max:120'],
            'actor' => ['nullable', 'string', 'max:120'],
            'before_id' => ['nullable', 'integer', 'min:1'],
            'limit' => ['nullable', 'integer', 'min:1', 'max:5000'],
        ]);

        $range = $data['range'] ?? 'all';
        $limit = (int) ($data['limit'] ?? 60);
        $base = DB::table('admin_activity')
            ->leftJoin('users', 'users.id', '=', 'admin_activity.actor_id');

        if (! $isSuperAdmin) {
            $base->where('admin_activity.actor_id', $actor->id);
        }

        $totalAll = (clone $base)->count();
        $actors = (clone $base)
            ->selectRaw("COALESCE(users.name, 'System') as actor_name")
            ->distinct()
            ->orderBy('actor_name')
            ->pluck('actor_name')
            ->values()
            ->all();

        $filtered = clone $base;
        $now = now();
        if ($range === 'today') {
            $filtered->where('admin_activity.created_at', '>=', $now->copy()->startOfDay());
        } elseif ($range === '7d') {
            $filtered->where('admin_activity.created_at', '>=', $now->copy()->subDays(7)->startOfDay());
        } elseif ($range === '30d') {
            $filtered->where('admin_activity.created_at', '>=', $now->copy()->subDays(30)->startOfDay());
        } elseif ($range === '90d') {
            $filtered->where('admin_activity.created_at', '>=', $now->copy()->subDays(90)->startOfDay());
        } elseif ($range === 'custom') {
            if (! empty($data['from'])) {
                $filtered->where('admin_activity.created_at', '>=', $data['from'].' 00:00:00');
            }
            if (! empty($data['to'])) {
                $filtered->where('admin_activity.created_at', '<=', $data['to'].' 23:59:59');
            }
        }

        if (! empty($data['actor']) && $data['actor'] !== 'all') {
            if ($data['actor'] === 'System') {
                $filtered->whereNull('admin_activity.actor_id');
            } else {
                $filtered->where('users.name', $data['actor']);
            }
        }

        if (! empty($data['q'])) {
            $like = '%'.strtolower(trim($data['q'])).'%';
            $filtered->where(function ($sub) use ($like) {
                $sub->whereRaw('LOWER(admin_activity.action) LIKE ?', [$like])
                    ->orWhereRaw('LOWER(admin_activity.subject) LIKE ?', [$like])
                    ->orWhereRaw("LOWER(COALESCE(users.name, 'system')) LIKE ?", [$like]);
            });
        }

        $totalMatching = (clone $filtered)->count();

        if (! empty($data['before_id'])) {
            $filtered->where('admin_activity.id', '<', (int) $data['before_id']);
        }

        $rows = $filtered
            ->select(
                'admin_activity.id',
                'admin_activity.action',
                'admin_activity.subject',
                'admin_activity.created_at',
                'users.name as actor_name',
            )
            ->orderByDesc('admin_activity.id')
            ->limit($limit + 1)
            ->get();

        $hasMore = $rows->count() > $limit;
        $items = $hasMore ? $rows->slice(0, $limit)->values() : $rows->values();
        $nextBeforeId = $hasMore && $items->isNotEmpty() ? (int) $items->last()->id : null;

        return response()->json([
            'items' => $items,
            'total_all' => $totalAll,
            'total_matching' => $totalMatching,
            'has_more' => $hasMore,
            'next_before_id' => $nextBeforeId,
            'actors' => $actors,
        ]);
    }

    public function toggleAccessMatrix(Request $request, int $user): JsonResponse
    {
        $actor = $request->user();
        $isSuperAdmin = RequireAdminAccess::isSuperAdmin($actor);
        $managedDeptIds = RequireAdminAccess::managedDepartmentIds($actor);

        $data = $request->validate([
            'key' => ['required', Rule::in([...UserAccessMatrix::ROLE_KEYS, ...UserAccessMatrix::FEATURE_KEYS])],
            'enabled' => ['required', 'boolean'],
            'department_id' => ['nullable', 'integer'],
        ]);

        $key = (string) $data['key'];
        $enabled = (bool) $data['enabled'];

        $result = DB::transaction(function () use ($request, $actor, $isSuperAdmin, $managedDeptIds, $user, $key, $enabled, $data): array {
            DB::table('users')->orderBy('id')->lockForUpdate()->get(['id']);
            $target = User::findOrFail($user);
            $before = [
                'system_role' => $target->system_role,
                'access' => UserAccessMatrix::resolve($target),
            ];

            if (! $isSuperAdmin) {
                abort_if(
                    in_array($key, UserAccessMatrix::SUPER_ADMIN_ONLY_KEYS, true),
                    403,
                    'Only a Super Administrator can change Super Admin, Department Admin, or MD access.'
                );
                if ($target->id !== $actor->id) {
                    abort_if(
                        RequireAdminAccess::isProtectedAccount($target),
                        403,
                        'You cannot modify access for administrator or executive accounts.'
                    );
                }
                $targetDeptIds = DB::table('department_memberships')
                    ->where('user_id', $target->id)
                    ->pluck('department_id')
                    ->map(fn ($id) => (int) $id)
                    ->unique()
                    ->values()
                    ->all();
                $inScope = array_intersect($targetDeptIds, $managedDeptIds) !== [];
                abort_unless($inScope, 403, 'You can only manage access for people within your assigned department.');
                if ($key === 'plan_editor' && array_diff($targetDeptIds, $managedDeptIds) !== []) {
                    abort(403, 'This person belongs to multiple departments; only a Super Administrator can change their global Plan editor role.');
                }
            }

            if ($target->id === $actor->id && ! $enabled && in_array($key, ['super_admin', 'dept_admin'], true)) {
                throw ValidationException::withMessages(['key' => 'You cannot remove your own administrator access.']);
            }

            $activeMemberships = DB::table('department_memberships as m')
                ->join('departments as d', 'd.id', '=', 'm.department_id')
                ->where('m.user_id', $target->id)
                ->where('d.is_active', true)
                ->get(['m.*']);

            $revokeSessions = false;

            if (in_array($key, UserAccessMatrix::FEATURE_KEYS, true)) {
                DB::table('user_access_grants')->updateOrInsert(
                    ['user_id' => $target->id, 'access_key' => 'feature.'.$key],
                    ['allowed' => $enabled, 'updated_by' => $actor->id, 'updated_at' => now(), 'created_at' => now()]
                );
            } elseif ($key === 'plan_editor') {
                if ($enabled) {
                    if ($activeMemberships->isEmpty()) {
                        throw ValidationException::withMessages(['key' => 'Assign this person to a department first before enabling Plan Editor access.']);
                    }
                    if (in_array($target->system_role, ['super_admin', 'md'], true)) {
                        throw ValidationException::withMessages(['key' => 'Super Admin and MD accounts cannot be assigned department-scoped Plan Editor access.']);
                    }
                    DB::table('user_access_grants')->updateOrInsert(
                        ['user_id' => $target->id, 'access_key' => 'role.plan_editor'],
                        ['allowed' => true, 'updated_by' => $actor->id, 'updated_at' => now(), 'created_at' => now()]
                    );
                } else {
                    DB::table('user_access_grants')->where('user_id', $target->id)->where('access_key', 'role.plan_editor')->delete();
                    if ($target->system_role === 'plan_editor') {
                        $target->system_role = UserAccessMatrix::hasRoleGrant($target->id, 'dept_admin') ? 'dept_admin' : 'member';
                        $revokeSessions = true;
                    }
                }
            } elseif ($key === 'dept_admin') {
                if ($enabled) {
                    if ($activeMemberships->isEmpty()) {
                        throw ValidationException::withMessages(['key' => 'Assign this person to a department first before enabling Department Admin access.']);
                    }
                    if (in_array($target->system_role, ['super_admin', 'md'], true)) {
                        throw ValidationException::withMessages(['key' => 'Super Admin already has full control; MD is company-wide read-only.']);
                    }
                    DB::table('user_access_grants')->updateOrInsert(
                        ['user_id' => $target->id, 'access_key' => 'role.dept_admin'],
                        ['allowed' => true, 'updated_by' => $actor->id, 'updated_at' => now(), 'created_at' => now()]
                    );
                } else {
                    DB::table('user_access_grants')->where('user_id', $target->id)->where('access_key', 'role.dept_admin')->delete();
                    if ($target->system_role === 'dept_admin') {
                        $target->system_role = UserAccessMatrix::hasRoleGrant($target->id, 'plan_editor') ? 'plan_editor' : 'member';
                        $revokeSessions = true;
                    }
                }
            } elseif ($key === 'super_admin') {
                if ($enabled) {
                    $target->system_role = 'super_admin';
                    DB::table('user_access_grants')->where('user_id', $target->id)->whereIn('access_key', ['role.dept_admin', 'role.plan_editor'])->delete();
                    $revokeSessions = true;
                } else {
                    $target->system_role = 'member';
                    $revokeSessions = true;
                }
            } elseif ($key === 'md') {
                if ($enabled) {
                    if ($activeMemberships->isNotEmpty()) {
                        throw ValidationException::withMessages(['key' => 'Remove department memberships before assigning Managing Director access.']);
                    }
                    $otherMd = DB::table('users')->where('system_role', 'md')->where('is_active', true)->where('id', '!=', $target->id)->exists();
                    if ($otherMd) {
                        throw ValidationException::withMessages(['key' => 'The company already has an active Managing Director account.']);
                    }
                    $target->system_role = 'md';
                    DB::table('user_access_grants')->where('user_id', $target->id)->whereIn('access_key', ['role.dept_admin', 'role.plan_editor'])->delete();
                    $revokeSessions = true;
                } else {
                    $target->system_role = 'member';
                    $revokeSessions = true;
                }
            } elseif (in_array($key, ['hof', 'manager', 'employee'], true)) {
                if (in_array($target->system_role, ['super_admin', 'md'], true)) {
                    throw ValidationException::withMessages(['key' => 'Department workflow roles apply to department staff accounts.']);
                }
                $scopedMemberships = $isSuperAdmin
                    ? $activeMemberships
                    : $activeMemberships->filter(fn ($m) => in_array((int) $m->department_id, $managedDeptIds, true))->values();
                $targetMembership = isset($data['department_id'])
                    ? $scopedMemberships->firstWhere('department_id', (int) $data['department_id'])
                    : $scopedMemberships->first();
                if (! $targetMembership) {
                    throw ValidationException::withMessages(['key' => 'Assign this person to an active department first.']);
                }
                $deptId = (int) $targetMembership->department_id;

                if ($enabled) {
                    if ($key === 'employee' && in_array($targetMembership->responsibility, ['hof', 'manager'], true)) {
                        $hasReports = DB::table('reporting_relationships')->where('department_id', $deptId)->where('manager_id', $target->id)->exists();
                        if ($hasReports) {
                            throw ValidationException::withMessages(['key' => 'Reassign this person’s direct reports before changing them to Employee.']);
                        }
                    }
                    if (in_array($target->system_role, ['plan_editor', 'dept_admin'], true)) {
                        DB::table('user_access_grants')->updateOrInsert(
                            ['user_id' => $target->id, 'access_key' => 'role.'.$target->system_role],
                            ['allowed' => true, 'updated_by' => $actor->id, 'updated_at' => now(), 'created_at' => now()]
                        );
                        $target->system_role = 'member';
                        $revokeSessions = true;
                    }
                    DB::table('department_memberships')
                        ->where('user_id', $target->id)
                        ->where('department_id', $deptId)
                        ->update(['responsibility' => $key, 'updated_at' => now()]);
                } else {
                    if ($key === 'employee') {
                        throw ValidationException::withMessages(['key' => 'Tick Manager or HOF to switch roles, or deactivate this account from People.']);
                    }
                    if ($targetMembership->responsibility === $key) {
                        $hasReports = DB::table('reporting_relationships')->where('department_id', $deptId)->where('manager_id', $target->id)->exists();
                        if ($hasReports) {
                            throw ValidationException::withMessages(['key' => 'Reassign this person’s direct reports before removing leadership access.']);
                        }
                        DB::table('department_memberships')
                            ->where('user_id', $target->id)
                            ->where('department_id', $deptId)
                            ->update(['responsibility' => 'employee', 'updated_at' => now()]);
                    }
                }
            }

            if ($revokeSessions) {
                $target->setRememberToken(Str::random(60));
                $target->save();
                if (config('session.driver') === 'database') {
                    DB::table(config('session.table', 'sessions'))->where('user_id', $target->id)->delete();
                }
            }

            $freshAccess = UserAccessMatrix::resolve($target);
            $after = [
                'key' => $key,
                'enabled' => $enabled,
                'system_role' => $target->system_role,
                'access' => $freshAccess,
            ];
            $this->record($request, 'access_matrix.updated', $target->name.' ('.$key.'='.($enabled ? 'on' : 'off').')', $before, $after);

            return [
                'user' => [
                    'id' => $target->id,
                    'system_role' => $target->system_role,
                    'is_active' => (bool) $target->is_active,
                ],
                'memberships' => DB::table('department_memberships')->where('user_id', $target->id)->get(),
                'access' => $freshAccess,
            ];
        });

        return response()->json($result);
    }

    public function saveUser(Request $request, ?User $user = null): JsonResponse
    {
        $actor = $request->user();
        $isSuperAdmin = RequireAdminAccess::isSuperAdmin($actor);
        $managedDeptIds = RequireAdminAccess::managedDepartmentIds($actor);

        $employeeNumber = strtoupper(trim((string) $request->input('employee_number')));
        $rawEmail = strtolower(trim((string) $request->input('email')));
        if ($rawEmail === '') {
            if (str_ends_with((string) $user?->email, '@directory.cpstl.invalid')) {
                $rawEmail = strtolower((string) $user->email);
            } else {
                $slug = strtolower((string) preg_replace('/[^a-z0-9._-]+/i', '-', $employeeNumber));
                $slug = trim($slug, '-');
                if ($slug === '') {
                    $slug = 'user-'.Str::lower(Str::random(6));
                }
                $candidate = $slug.'@directory.cpstl.invalid';
                while (User::where('email', $candidate)->when($user?->id, fn ($q, $id) => $q->where('id', '!=', $id))->exists()) {
                    $candidate = $slug.'-'.Str::lower(Str::random(4)).'@directory.cpstl.invalid';
                }
                $rawEmail = $candidate;
            }
        }

        $request->merge([
            'email' => $rawEmail,
            'employee_number' => $employeeNumber,
        ]);
        $exists = $user?->exists ?? false;
        $data = $request->validate([
            'name' => ['required', 'string', 'max:120'],
            'email' => ['required', 'email', 'max:180', Rule::unique('users')->ignore($user?->id)],
            'employee_number' => ['required', 'string', 'max:40', Rule::unique('users')->ignore($user?->id)],
            'designation' => ['required', 'string', 'max:120'],
            'grade' => ['nullable', 'string', 'max:30'],
            'contact' => ['sometimes', 'nullable', 'string', 'max:40'],
            'personnel_area' => ['sometimes', 'nullable', 'string', 'max:120'],
            'system_role' => ['required', Rule::in(['super_admin', 'dept_admin', 'md', 'plan_editor', 'member'])],
            'is_active' => ['required', 'boolean'],
            'password' => [$exists ? 'nullable' : 'required', 'string', 'min:6', 'max:128'],
            'memberships' => ['present', 'array', 'max:30'],
            'memberships.*.department_id' => ['required', 'integer', 'distinct', Rule::exists('departments', 'id')->where('is_active', true)],
            'memberships.*.responsibility' => ['sometimes', 'required', Rule::in(['hof', 'manager', 'employee'])],
            'memberships.*.responsibility_title' => ['nullable', 'string', 'max:120'],
            'memberships.*.manager_ids' => ['sometimes', 'array', 'max:10'],
            'memberships.*.manager_ids.*' => ['required', 'integer', Rule::exists('users', 'id')->where('is_active', true)],
        ]);

        if ($data['system_role'] === 'md' && $data['memberships'] !== []) {
            throw ValidationException::withMessages(['memberships' => 'The Managing Director has company-wide access and cannot be assigned to a department.']);
        }
        if ($data['system_role'] === 'dept_admin' && $data['memberships'] === []) {
            throw ValidationException::withMessages(['memberships' => 'Assign at least one department to a Department Admin.']);
        }
        if ($data['is_active'] && str_ends_with($data['email'], '@pending.cpstl.invalid')) {
            throw ValidationException::withMessages(['email' => 'Enter the employee’s work email before activating the account.']);
        }
        if ($data['is_active'] && str_ends_with((string) $user?->email, '@pending.cpstl.invalid') && empty($data['password'])) {
            throw ValidationException::withMessages(['password' => 'Set an initial password before activating the imported account.']);
        }

        if ($user?->id === $actor->id && (! $data['is_active'] || $data['system_role'] !== $actor->system_role)) {
            throw ValidationException::withMessages(['system_role' => 'You cannot deactivate or remove administrator access from your current account.']);
        }

        if (! $isSuperAdmin) {
            if ($exists && $user->id === $actor->id) {
                $submittedIds = collect($data['memberships'])->pluck('department_id')->map(fn ($id) => (int) $id)->sort()->values()->all();
                $expectedIds = collect($managedDeptIds)->sort()->values()->all();
                if ($submittedIds !== $expectedIds) {
                    throw ValidationException::withMessages(['memberships' => 'Only a Super Administrator can change your assigned departments.']);
                }
            } else {
                if ($exists) {
                    abort_if(RequireAdminAccess::isProtectedAccount($user), 403, 'You cannot modify administrator or executive accounts.');
                    $targetDeptIds = DB::table('department_memberships')
                        ->where('user_id', $user->id)
                        ->pluck('department_id')
                        ->map(fn ($id) => (int) $id)
                        ->unique()
                        ->values()
                        ->all();
                    $inScope = array_intersect($targetDeptIds, $managedDeptIds) !== [];
                    abort_unless($inScope, 403, 'You can only manage people within your assigned department.');
                    $hasExternalDept = array_diff($targetDeptIds, $managedDeptIds) !== [];
                    if ($hasExternalDept) {
                        $mutatesGlobalAccount = ! empty($data['password'])
                            || strtolower((string) $data['email']) !== strtolower((string) $user->email)
                            || (string) ($data['employee_number'] ?? '') !== (string) ($user->employee_number ?? '')
                            || (bool) $data['is_active'] !== (bool) $user->is_active
                            || $data['system_role'] !== $user->system_role;
                        abort_if(
                            $mutatesGlobalAccount,
                            403,
                            'This person also belongs to another department. Only a Super Administrator can change their password, email, active status, or system role.'
                        );
                    }
                }
                if (! in_array($data['system_role'], ['member', 'plan_editor'], true)) {
                    throw ValidationException::withMessages(['system_role' => 'Department administrators can only assign Team member or Plan editor access.']);
                }
            }
            if ($data['memberships'] === []) {
                throw ValidationException::withMessages(['memberships' => 'Assign the person to your managed department.']);
            }
            foreach ($data['memberships'] as $index => $membership) {
                if (! in_array((int) $membership['department_id'], $managedDeptIds, true)) {
                    throw ValidationException::withMessages(["memberships.$index.department_id" => 'You can only assign people to your managed department.']);
                }
            }
        }

        $saved = DB::transaction(function () use ($request, $user, $data, $exists, $isSuperAdmin, $managedDeptIds) {
            // Serialize organization edits, including graph validation, across administrators.
            DB::table('users')->orderBy('id')->lockForUpdate()->get(['id']);
            if ($data['system_role'] === 'md' && $data['is_active']
                && DB::table('users')->where('system_role', 'md')->where('is_active', true)->where('id', '!=', $user?->id ?? 0)->exists()) {
                throw ValidationException::withMessages(['system_role' => 'The company already has an active Managing Director account.']);
            }
            $before = $exists ? $this->userState($user) : null;
            $previousMemberships = collect($before['memberships'] ?? [])->keyBy('department_id');
            foreach ($data['memberships'] as &$membership) {
                $membership['responsibility'] ??= $previousMemberships->get($membership['department_id'])?->responsibility ?? 'employee';
                $membership['manager_ids'] ??= collect($before['reporting'] ?? [])
                    ->where('department_id', $membership['department_id'])->pluck('manager_id')->all();
            }
            unset($membership);

            $preservedMemberships = [];
            if ($exists && ! $isSuperAdmin) {
                $preservedMemberships = collect($before['memberships'] ?? [])
                    ->filter(fn ($m) => ! in_array((int) $m->department_id, $managedDeptIds, true))
                    ->map(fn ($m) => [
                        'department_id' => (int) $m->department_id,
                        'responsibility' => $m->responsibility,
                        'responsibility_title' => $m->responsibility_title,
                        'manager_ids' => collect($before['reporting'] ?? [])
                            ->where('department_id', $m->department_id)
                            ->pluck('manager_id')
                            ->map(fn ($id) => (int) $id)
                            ->all(),
                    ])
                    ->values()
                    ->all();
            }

            $this->validateReporting([...$data, 'memberships' => [...$data['memberships'], ...$preservedMemberships]], $user?->id);
            $attributes = collect($data)->except(['memberships', 'password'])->all();
            $revokeSessions = $exists && (! empty($data['password']) || (bool) $user->is_active !== (bool) $data['is_active'] || $user->system_role !== $data['system_role']);
            if (! empty($data['password'])) {
                $attributes['password'] = $data['password'];
            }
            $saved = $user ?? new User;
            if ($revokeSessions) {
                $saved->setRememberToken(Str::random(60));
            }
            $saved->fill($attributes)->save();
            if (! empty($data['password']) && ! in_array($saved->system_role, ['super_admin', 'dept_admin'], true) && str_ends_with($saved->email, '@directory.cpstl.invalid')) {
                $saved->must_change_password = true;
                $saved->password_changed_at = null;
                $saved->save();
            }
            if ($revokeSessions && config('session.driver') === 'database') {
                DB::table(config('session.table', 'sessions'))->where('user_id', $saved->id)->delete();
            }

            if ($isSuperAdmin) {
                DB::table('reporting_relationships')->where('user_id', $saved->id)->delete();
                DB::table('department_memberships')->where('user_id', $saved->id)->delete();
            } else {
                DB::table('reporting_relationships')->where('user_id', $saved->id)->whereIn('department_id', $managedDeptIds)->delete();
                DB::table('department_memberships')->where('user_id', $saved->id)->whereIn('department_id', $managedDeptIds)->delete();
            }
            foreach ($data['memberships'] as $membership) {
                $title = array_key_exists('responsibility_title', $membership)
                    ? $membership['responsibility_title']
                    : $previousMemberships->get($membership['department_id'])?->responsibility_title;
                DB::table('department_memberships')->insert([
                    'user_id' => $saved->id, 'department_id' => $membership['department_id'],
                    'responsibility_title' => $title,
                    'responsibility' => $membership['responsibility'], 'created_at' => now(), 'updated_at' => now(),
                ]);
                foreach ($membership['manager_ids'] as $managerId) {
                    DB::table('reporting_relationships')->insert([
                        'department_id' => $membership['department_id'], 'user_id' => $saved->id,
                        'manager_id' => $managerId, 'created_at' => now(), 'updated_at' => now(),
                    ]);
                }
            }
            $this->record($request, $exists ? 'user.updated' : 'user.created', $saved->name, $before, $this->userState($saved));

            return $saved;
        });

        return response()->json(['user' => $saved], $exists ? 200 : 201);
    }

    public function removeUser(Request $request, int $user): JsonResponse
    {
        abort_if($request->user()->id === $user, 422, 'You cannot remove the account you are signed in with.');

        DB::transaction(function () use ($request, $user): void {
            DB::table('users')->orderBy('id')->lockForUpdate()->get(['id']);
            $person = User::findOrFail($user);
            if (! RequireAdminAccess::isSuperAdmin($request->user())) {
                $managedDeptIds = RequireAdminAccess::managedDepartmentIds($request->user());
                abort_if(RequireAdminAccess::isProtectedAccount($person), 403, 'You cannot remove administrator or executive accounts.');
                $personDeptIds = DB::table('department_memberships')->where('user_id', $user)->pluck('department_id')->map(fn ($id) => (int) $id)->unique()->values()->all();
                abort_if($personDeptIds === [] || array_intersect($personDeptIds, $managedDeptIds) === [], 403, 'You can only remove people within your assigned department.');
                abort_if(array_diff($personDeptIds, $managedDeptIds) !== [], 403, 'This person also belongs to another department and can only be removed by a Super Administrator.');
            }
            abort_if(DB::table('reporting_relationships')->where('manager_id', $user)->exists(), 409,
                'Reassign this person’s direct reports before removing the account.');

            DB::table('reporting_relationships')->where('user_id', $user)->delete();
            DB::table('department_memberships')->where('user_id', $user)->delete();
            DB::table('work_notifications')->where('user_id', $user)->delete();
            DB::table('sessions')->where('user_id', $user)->delete();
            DB::table('password_reset_tokens')->where('email', $person->email)->delete();
            $avatarPath = $person->avatar_path;
            try {
                $person->delete();
            } catch (QueryException $exception) {
                if ($this->isForeignKeyViolation($exception)) {
                    abort(409, 'This person is linked to saved work or audit history. Keep the account inactive to preserve those records.');
                }
                throw $exception;
            }
            if ($avatarPath) {
                Storage::disk('local')->delete($avatarPath);
            }

            $this->record($request, 'user.removed', $person->name, $person->only(['id', 'employee_number']), null);
        });

        return response()->json(['message' => 'Person removed.']);
    }

    public function removeDepartment(Request $request, int $department): JsonResponse
    {
        DB::transaction(function () use ($request, $department): void {
            $query = DB::table('departments')->where('id', $department);
            $record = (clone $query)->lockForUpdate()->first();
            abort_unless($record, 404, 'Department not found.');
            abort_if(DB::table('department_memberships')->where('department_id', $department)->exists(), 409,
                'Move or remove the department’s people assignments before removing it.');

            try {
                $query->delete();
            } catch (QueryException $exception) {
                if ($this->isForeignKeyViolation($exception)) {
                    abort(409, 'This department is linked to saved work or reporting records and cannot be removed.');
                }
                throw $exception;
            }
            $this->record($request, 'department.removed', $record->name, (array) $record, null);
        });

        return response()->json(['message' => 'Department removed.']);
    }

    private function isForeignKeyViolation(QueryException $exception): bool
    {
        return ($exception->errorInfo[0] ?? null) === '23000'
            && ((int) ($exception->errorInfo[1] ?? 0) === 547
                || str_contains(strtoupper($exception->errorInfo[2] ?? ''), 'FOREIGN KEY'));
    }

    public function saveDepartmentReporting(Request $request, int $department): JsonResponse
    {
        if (! RequireAdminAccess::isSuperAdmin($request->user())) {
            abort_unless(
                in_array($department, RequireAdminAccess::managedDepartmentIds($request->user()), true),
                403,
                'You can only manage reporting for your assigned department.'
            );
        }

        $data = $request->validate([
            'changes' => ['required', 'array', 'max:500'],
            'changes.*.user_id' => ['required', 'integer', 'distinct', 'min:1'],
            'changes.*.manager_ids' => ['present', 'array', 'max:10'],
            'changes.*.manager_ids.*' => ['required', 'integer', 'min:1'],
            'changes.*.expected_manager_ids' => ['present', 'array', 'max:10'],
            'changes.*.expected_manager_ids.*' => ['required', 'integer', 'min:1'],
            'changes.*.responsibility' => ['sometimes', 'required', Rule::in(['hof', 'manager', 'employee'])],
            'changes.*.expected_responsibility' => ['required_with:changes.*.responsibility', Rule::in(['hof', 'manager', 'employee'])],
        ]);

        $links = DB::transaction(function () use ($request, $department, $data) {
            DB::table('users')->orderBy('id')->lockForUpdate()->get(['id']);
            $record = DB::table('departments')->where('is_active', true)->lockForUpdate()->find($department);
            abort_unless($record, 404, 'Choose an active department.');
            $members = DB::table('department_memberships as m')->join('users as u', 'u.id', '=', 'm.user_id')
                ->where('m.department_id', $department)->where('u.system_role', '!=', 'md')
                ->get(['u.id', 'u.is_active', 'u.system_role', 'm.responsibility'])->keyBy('id');
            $reporting = DB::table('reporting_relationships')->where('department_id', $department);
            $graph = $reporting->get()->groupBy('user_id')->map(function ($rows): array {
                return $rows->pluck('manager_id')->map(fn ($id): int => (int) $id)->sort()->values()->all();
            })->all();
            $before = [];
            $after = [];
            $rolesBefore = [];
            $rolesAfter = [];
            foreach ($data['changes'] as $change) {
                if (! array_key_exists('responsibility', $change)) {
                    continue;
                }
                $member = $members->get($change['user_id']);
                abort_unless($member && $member->responsibility === $change['expected_responsibility'], 409,
                    'This person’s workflow access changed. Reload the structure before saving.');
                abort_unless($member->system_role === 'member', 422, 'Department workflow access applies to team member accounts.');
                if ($member->responsibility !== $change['responsibility']) {
                    $rolesBefore[$member->id] = $member->responsibility;
                    $rolesAfter[$member->id] = $change['responsibility'];
                    $member->responsibility = $change['responsibility'];
                }
            }

            foreach ($data['changes'] as $index => $change) {
                $userId = (int) $change['user_id'];
                $expected = array_map('intval', $change['expected_manager_ids']);
                sort($expected);
                abort_unless($members->has($userId) && ($graph[$userId] ?? []) === $expected, 409,
                    'This department or its reporting links changed. Reload the structure before saving.');
                $managerIds = array_map('intval', $change['manager_ids']);
                sort($managerIds);
                $field = "changes.$index.manager_ids";
                if (count($managerIds) !== count(array_unique($managerIds))) {
                    throw ValidationException::withMessages([$field => 'Choose each reporting manager only once.']);
                }
                foreach ($managerIds as $managerId) {
                    $manager = $members->get($managerId);
                    if ($managerId === $userId || ! $manager?->is_active || ! in_array($manager->responsibility, ['hof', 'manager'], true)) {
                        throw ValidationException::withMessages([$field => 'Choose another active HOF or manager in this department.']);
                    }
                }
                if ($managerIds !== $expected) {
                    $before[$userId] = $expected;
                    $after[$userId] = $managerIds;
                    $graph[$userId] = $managerIds;
                }
            }

            foreach ($after as $userId => $managerIds) {
                foreach ($managerIds as $managerId) {
                    if ($this->reaches($graph, $managerId, $userId, [])) {
                        throw ValidationException::withMessages(['changes' => 'These changes would create a circular reporting structure.']);
                    }
                }
            }
            foreach ($graph as $managerIds) {
                foreach ($managerIds as $managerId) {
                    abort_unless(in_array($members->get($managerId)?->responsibility, ['hof', 'manager'], true), 422,
                        'Move this person’s direct reports before changing their workflow access to Employee.');
                }
            }
            foreach ($rolesAfter as $userId => $responsibility) {
                DB::table('department_memberships')->where('department_id', $department)->where('user_id', $userId)
                    ->update(['responsibility' => $responsibility, 'updated_at' => now()]);
            }
            foreach ($after as $userId => $managerIds) {
                (clone $reporting)->where('user_id', $userId)->delete();
                foreach ($managerIds as $managerId) {
                    DB::table('reporting_relationships')->insert([
                        'department_id' => $department, 'user_id' => $userId, 'manager_id' => $managerId,
                        'created_at' => now(), 'updated_at' => now(),
                    ]);
                }
            }
            if ($after !== []) {
                $this->record($request, 'department.reporting_updated', $record->name, $before, $after);
            }
            if ($rolesAfter !== []) {
                $this->record($request, 'department.workflow_access_updated', $record->name, $rolesBefore, $rolesAfter);
            }

            return $reporting->get();
        });

        return response()->json([
            'links' => $links,
            'memberships' => DB::table('department_memberships')->where('department_id', $department)->get(),
        ]);
    }

    private function validateReporting(array $data, ?int $userId): void
    {
        $proposed = collect($data['memberships'])->keyBy('department_id');
        $existingReports = DB::table('reporting_relationships')->where('manager_id', $userId ?? 0)->get();
        foreach ($existingReports as $report) {
            $membership = $proposed->get($report->department_id);
            if (! $data['is_active'] || ! $membership || ! in_array($membership['responsibility'], ['hof', 'manager'])) {
                throw ValidationException::withMessages(['memberships' => 'Reassign this person’s reporting employees before removing their department leadership or deactivating their account.']);
            }
        }

        foreach ($data['memberships'] as $index => $membership) {
            if (! DB::table('departments')->where('id', $membership['department_id'])->where('is_active', true)->exists()) {
                throw ValidationException::withMessages(["memberships.$index.department_id" => 'Select an active department.']);
            }
            if (count($membership['manager_ids']) !== count(array_unique($membership['manager_ids']))) {
                throw ValidationException::withMessages(["memberships.$index.manager_ids" => 'Choose each reporting manager only once per department.']);
            }
            $departmentId = $membership['department_id'];
            $graph = DB::table('reporting_relationships')->where('department_id', $departmentId)
                ->when($userId, fn ($query) => $query->where('user_id', '!=', $userId))
                ->get()->groupBy('user_id')->map(fn ($rows) => $rows->pluck('manager_id')->all())->all();
            foreach ($membership['manager_ids'] as $managerId) {
                $valid = DB::table('department_memberships')->join('users', 'users.id', '=', 'department_memberships.user_id')
                    ->where('department_id', $departmentId)->where('user_id', $managerId)
                    ->where('users.is_active', true)->where('users.system_role', '!=', 'md')->whereIn('responsibility', ['hof', 'manager'])->exists();
                if (! $valid || $managerId === $userId) {
                    throw ValidationException::withMessages(["memberships.$index.manager_ids" => 'Choose an active HOF or manager in the same department. A person cannot report to themselves.']);
                }
                if ($userId && $this->reaches($graph, $managerId, $userId, [])) {
                    throw ValidationException::withMessages(["memberships.$index.manager_ids" => 'This reporting relationship would create a circular hierarchy.']);
                }
            }
        }
    }

    private function reaches(array $graph, int $node, int $target, array $seen): bool
    {
        if ($node === $target) {
            return true;
        }
        if (isset($seen[$node])) {
            return false;
        }
        $seen[$node] = true;
        foreach ($graph[$node] ?? [] as $parent) {
            if ($this->reaches($graph, (int) $parent, $target, $seen)) {
                return true;
            }
        }

        return false;
    }

    public function saveDepartment(Request $request, ?int $department = null): JsonResponse
    {
        $before = $department ? DB::table('departments')->find($department) : null;
        if ($department) {
            abort_unless($before, 404);
        }
        $data = $request->validate([
            'name' => ['required', 'string', 'max:120', Rule::unique('departments')->ignore($department)],
            'code' => ['required', 'string', 'max:20', 'regex:/^[A-Z0-9-]+$/', Rule::unique('departments')->ignore($department)],
            'description' => ['nullable', 'string', 'max:500'],
            'color' => ['required', 'regex:/^#[0-9a-fA-F]{6}$/'],
            'is_active' => ['required', 'boolean'],
        ]);

        $id = DB::transaction(function () use ($request, $department, $data, $before) {
            DB::table('users')->orderBy('id')->lockForUpdate()->get(['id']);
            if (! $data['is_active'] && $department && DB::table('department_memberships')->where('department_id', $department)->exists()) {
                throw ValidationException::withMessages(['is_active' => 'Move or remove department memberships before archiving this department.']);
            }
            if ($department) {
                DB::table('departments')->where('id', $department)->update([...$data, 'updated_at' => now()]);
                $id = $department;
            } else {
                $id = DB::table('departments')->insertGetId([...$data, 'created_at' => now(), 'updated_at' => now()]);
            }
            $this->record($request, $department ? 'department.updated' : 'department.created', $data['name'], $before, $data);

            return $id;
        });

        return response()->json(['id' => $id], $department ? 200 : 201);
    }

    private function userState(User $user): array
    {
        return [
            ...$user->only(['id', 'name', 'email', 'employee_number', 'designation', 'grade', 'system_role', 'is_active', 'contact', 'personnel_area', 'source_function']),
            'memberships' => DB::table('department_memberships')->where('user_id', $user->id)->get()->toArray(),
            'reporting' => DB::table('reporting_relationships')->where('user_id', $user->id)->get()->toArray(),
        ];
    }

    private function record(Request $request, string $action, string $subject, mixed $before, mixed $after): void
    {
        DB::table('admin_activity')->insert([
            'actor_id' => $request->user()->id, 'action' => $action, 'subject' => $subject,
            'before_data' => $before === null ? null : json_encode($before),
            'after_data' => json_encode($after), 'created_at' => now(),
        ]);
    }
}
