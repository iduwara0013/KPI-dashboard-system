<?php

namespace App\Http\Controllers;

use App\Http\Middleware\RequireAdminAccess;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\StreamedResponse;

class ProfilePhotoController extends Controller
{
    public static function url(int $userId, ?string $avatarPath): ?string
    {
        if (! $avatarPath) {
            return null;
        }

        return '/api/users/'.$userId.'/avatar?v='.substr(md5($avatarPath), 0, 10);
    }

    public function show(int $user): StreamedResponse
    {
        $avatarPath = DB::table('users')->where('id', $user)->value('avatar_path');
        abort_unless($avatarPath && Storage::disk('local')->exists($avatarPath), 404);

        return Storage::disk('local')->response($avatarPath, basename($avatarPath), [
            'Cache-Control' => 'private, max-age=86400',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }

    public function uploadSelf(Request $request): JsonResponse
    {
        $user = $request->user();
        abort_unless($user?->is_active, 403);

        return $this->storePhoto($request, $user, 'profile.avatar_updated');
    }

    public function removeSelf(Request $request): JsonResponse
    {
        $user = $request->user();
        abort_unless($user?->is_active, 403);

        return $this->deletePhoto($request, $user, 'profile.avatar_removed');
    }

    public function uploadForUser(Request $request, int $user): JsonResponse
    {
        $target = User::findOrFail($user);
        $this->authorizeAdminForTarget($request->user(), $target);

        return $this->storePhoto($request, $target, 'user.avatar_updated');
    }

    public function removeForUser(Request $request, int $user): JsonResponse
    {
        $target = User::findOrFail($user);
        $this->authorizeAdminForTarget($request->user(), $target);

        return $this->deletePhoto($request, $target, 'user.avatar_removed');
    }

    private function authorizeAdminForTarget(User $actor, User $target): void
    {
        if (RequireAdminAccess::isSuperAdmin($actor)) {
            return;
        }

        abort_unless(RequireAdminAccess::isDeptAdmin($actor), 403, 'Administrator access is required.');

        if ($actor->id === $target->id) {
            return;
        }

        abort_if(
            in_array($target->system_role, ['super_admin', 'md', 'dept_admin'], true),
            403,
            'You cannot update photos for administrator or executive accounts.'
        );

        $managedDeptIds = RequireAdminAccess::managedDepartmentIds($actor);
        $inScope = DB::table('department_memberships')
            ->where('user_id', $target->id)
            ->whereIn('department_id', $managedDeptIds)
            ->exists();

        abort_unless($inScope, 403, 'You can only update photos for people within your assigned department.');
    }

    private function storePhoto(Request $request, User $target, string $action): JsonResponse
    {
        $request->validate([
            'photo' => ['required', 'file', 'image', 'mimes:jpg,jpeg,png,webp', 'max:3072'],
        ]);

        $file = $request->file('photo');
        $extension = strtolower($file->guessExtension() ?: $file->getClientOriginalExtension() ?: 'jpg');
        if (! in_array($extension, ['jpg', 'jpeg', 'png', 'webp'], true)) {
            $extension = 'jpg';
        }
        $filename = $target->id.'-'.Str::random(16).'.'.$extension;
        $newPath = Storage::disk('local')->putFileAs('avatars', $file, $filename);
        abort_unless($newPath !== false, 500, 'Could not store profile photo.');

        $previousPath = $target->avatar_path;
        DB::transaction(function () use ($request, $target, $newPath, $action): void {
            DB::table('users')->where('id', $target->id)->update([
                'avatar_path' => $newPath,
                'updated_at' => now(),
            ]);
            DB::table('admin_activity')->insert([
                'actor_id' => $request->user()->id,
                'action' => $action,
                'subject' => $target->name,
                'created_at' => now(),
            ]);
        });
        $target->avatar_path = $newPath;

        if ($previousPath && $previousPath !== $newPath) {
            Storage::disk('local')->delete($previousPath);
        }

        return response()->json([
            'user_id' => $target->id,
            'avatar_url' => self::url($target->id, $newPath),
        ]);
    }

    private function deletePhoto(Request $request, User $target, string $action): JsonResponse
    {
        $previousPath = $target->avatar_path;
        DB::transaction(function () use ($request, $target, $action): void {
            DB::table('users')->where('id', $target->id)->update([
                'avatar_path' => null,
                'updated_at' => now(),
            ]);
            DB::table('admin_activity')->insert([
                'actor_id' => $request->user()->id,
                'action' => $action,
                'subject' => $target->name,
                'created_at' => now(),
            ]);
        });
        $target->avatar_path = null;

        if ($previousPath) {
            Storage::disk('local')->delete($previousPath);
        }

        return response()->json([
            'user_id' => $target->id,
            'avatar_url' => null,
        ]);
    }
}
