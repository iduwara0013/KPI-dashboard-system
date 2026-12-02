<?php

namespace App\Http\Middleware;

use App\Models\User;
use App\Support\UserAccessMatrix;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\Response;

class RequireAdminAccess
{
    public static function isSuperAdmin(?User $user): bool
    {
        return (bool) ($user?->is_active && $user->system_role === 'super_admin');
    }

    public static function isDeptAdmin(?User $user): bool
    {
        return (bool) ($user?->is_active && ($user->system_role === 'dept_admin' || UserAccessMatrix::hasRoleGrant((int) $user->id, 'dept_admin')));
    }

    /** @return list<int> */
    public static function managedDepartmentIds(User $user): array
    {
        if (self::isSuperAdmin($user)) {
            return DB::table('departments')->where('is_active', true)->pluck('id')->map(fn ($id) => (int) $id)->values()->all();
        }

        if (! self::isDeptAdmin($user)) {
            return [];
        }

        return DB::table('department_memberships as m')
            ->join('departments as d', 'd.id', '=', 'm.department_id')
            ->where('m.user_id', $user->id)
            ->where('d.is_active', true)
            ->pluck('m.department_id')
            ->map(fn ($id) => (int) $id)
            ->unique()
            ->values()
            ->all();
    }

    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();
        $allowed = self::isSuperAdmin($user)
            || (self::isDeptAdmin($user) && self::managedDepartmentIds($user) !== []);

        abort_unless($allowed, 403, 'An active administrator account is required.');

        return $next($request);
    }
}
