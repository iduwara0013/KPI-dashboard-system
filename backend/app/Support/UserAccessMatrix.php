<?php

namespace App\Support;

use App\Models\User;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

class UserAccessMatrix
{
    public const ROLE_KEYS = [
        'super_admin',
        'dept_admin',
        'md',
        'plan_editor',
        'hof',
        'manager',
        'employee',
    ];

    public const FEATURE_KEYS = [
        'tv_display',
        'monthly_kpi',
        'extra_work',
        'incidents',
        'documents',
        'scorecard',
    ];

    public const SUPER_ADMIN_ONLY_KEYS = [
        'super_admin',
        'dept_admin',
        'md',
    ];

    public static function grantKey(string $key): string
    {
        return in_array($key, self::FEATURE_KEYS, true) ? 'feature.'.$key : 'role.'.$key;
    }

    public static function tableReady(): bool
    {
        static $checked = null;
        if ($checked === true) {
            return true;
        }
        $exists = Schema::hasTable('user_access_grants');
        if ($exists) {
            $checked = true;
        }

        return $exists;
    }

    /** @return array<string, bool> keyed by access_key */
    public static function rawGrantsForUser(int $userId): array
    {
        if (! self::tableReady()) {
            return [];
        }

        return DB::table('user_access_grants')
            ->where('user_id', $userId)
            ->pluck('allowed', 'access_key')
            ->map(fn ($v) => (bool) $v)
            ->all();
    }

    /** @param list<int> $userIds @return array<int, array<string, bool>> */
    public static function rawGrantsForUsers(array $userIds): array
    {
        if ($userIds === [] || ! self::tableReady()) {
            return [];
        }

        $grouped = [];
        $rows = DB::table('user_access_grants')
            ->whereIn('user_id', $userIds)
            ->get(['user_id', 'access_key', 'allowed']);

        foreach ($rows as $row) {
            $grouped[(int) $row->user_id][$row->access_key] = (bool) $row->allowed;
        }

        return $grouped;
    }

    public static function hasRoleGrant(int $userId, string $role): bool
    {
        $grants = self::rawGrantsForUser($userId);

        return (bool) ($grants['role.'.$role] ?? false);
    }

    /**
     * Resolve full effective access flags for one user.
     *
     * @param  array<string, bool>|null  $grants
     * @param  list<string>|null  $responsibilities  active department responsibilities for this user
     * @return array<string, bool>
     */
    public static function resolve(object $user, ?array $grants = null, ?array $responsibilities = null): array
    {
        $userId = (int) $user->id;
        $isActive = (bool) ($user->is_active ?? false);
        if (! $isActive) {
            return array_fill_keys([...self::ROLE_KEYS, ...self::FEATURE_KEYS], false);
        }

        $grants ??= self::rawGrantsForUser($userId);
        if ($responsibilities === null) {
            $responsibilities = DB::table('department_memberships as m')
                ->join('departments as d', 'd.id', '=', 'm.department_id')
                ->where('m.user_id', $userId)
                ->where('d.is_active', true)
                ->pluck('m.responsibility')
                ->unique()
                ->values()
                ->all();
        }

        $sysRole = (string) $user->system_role;
        $hasActiveDept = $responsibilities !== [];

        $isSuperAdmin = $sysRole === 'super_admin';
        $isMd = $sysRole === 'md';
        $isDeptAdmin = ($sysRole === 'dept_admin' || (bool) ($grants['role.dept_admin'] ?? false)) && $hasActiveDept;
        $isPlanEditor = ($sysRole === 'plan_editor' || (bool) ($grants['role.plan_editor'] ?? false)) && $hasActiveDept;

        $isMember = $sysRole === 'member';
        $isHof = $isMember && in_array('hof', $responsibilities, true);
        $isManager = $isMember && in_array('manager', $responsibilities, true);
        $isEmployee = $isMember && in_array('employee', $responsibilities, true);

        $defaults = [
            'tv_display' => $isMd || $isHof || $isManager,
            'monthly_kpi' => $isMd || $isPlanEditor || $isMember,
            'extra_work' => $isMd || $isPlanEditor || $isMember,
            'incidents' => $isMd || $isSuperAdmin || $isPlanEditor || $isMember,
            'documents' => $isMd || $isSuperAdmin || $isPlanEditor || $isMember,
            'scorecard' => $isMd || $isSuperAdmin || $isPlanEditor || $isMember,
        ];

        $features = [];
        foreach (self::FEATURE_KEYS as $feature) {
            $gKey = 'feature.'.$feature;
            $features[$feature] = array_key_exists($gKey, $grants)
                ? (bool) $grants[$gKey]
                : $defaults[$feature];
        }

        return [
            'super_admin' => $isSuperAdmin,
            'dept_admin' => $isDeptAdmin,
            'md' => $isMd,
            'plan_editor' => $isPlanEditor,
            'hof' => $isHof,
            'manager' => $isManager,
            'employee' => $isEmployee,
            ...$features,
        ];
    }

    public static function can(?User $user, string $feature): bool
    {
        if (! $user || ! $user->is_active) {
            return false;
        }

        return (bool) (self::resolve($user)[$feature] ?? false);
    }

    /**
     * Build effective access map for a batch of users efficiently (2 queries total).
     *
     * @param  Collection<int, object>  $users
     * @param  Collection<int, object>  $memberships
     * @param  Collection<int, object>  $departments
     * @return array<int, array<string, bool>>
     */
    public static function resolveBatch(Collection $users, Collection $memberships, Collection $departments): array
    {
        $activeDeptIds = $departments->filter(fn ($d) => (bool) $d->is_active)->pluck('id')->map(fn ($id) => (int) $id)->flip();
        $userIds = $users->pluck('id')->map(fn ($id) => (int) $id)->all();
        $grantsByUser = self::rawGrantsForUsers($userIds);

        $respByUser = [];
        foreach ($memberships as $m) {
            if (! $activeDeptIds->has((int) $m->department_id)) {
                continue;
            }
            $uid = (int) $m->user_id;
            $respByUser[$uid][] = (string) $m->responsibility;
        }

        $result = [];
        foreach ($users as $user) {
            $uid = (int) $user->id;
            $resps = array_values(array_unique($respByUser[$uid] ?? []));
            $result[$uid] = self::resolve($user, $grantsByUser[$uid] ?? [], $resps);
        }

        return $result;
    }
}
