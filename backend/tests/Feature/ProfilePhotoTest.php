<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class ProfilePhotoTest extends TestCase
{
    use RefreshDatabase;

    private function department(string $code): int
    {
        return DB::table('departments')->insertGetId([
            'name' => $code.' Department', 'code' => $code, 'color' => '#23796b', 'is_active' => true,
            'created_at' => now(), 'updated_at' => now(),
        ]);
    }

    private function membership(User $user, int $department, string $role = 'employee'): void
    {
        DB::table('department_memberships')->insert([
            'user_id' => $user->id, 'department_id' => $department, 'responsibility' => $role,
            'created_at' => now(), 'updated_at' => now(),
        ]);
    }

    private function fakePng(string $name = 'avatar.png'): UploadedFile
    {
        // Minimal valid 1x1 transparent PNG so tests work even without GD extension.
        $png = base64_decode(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
            true
        );

        return UploadedFile::fake()->createWithContent($name, $png);
    }

    public function test_any_logged_in_user_can_upload_view_and_remove_own_profile_photo(): void
    {
        Storage::fake('local');

        $dept = $this->department('IT');
        $employee = User::factory()->create(['system_role' => 'member', 'is_active' => true]);
        $this->membership($employee, $dept, 'hof');

        // Reject non-image files
        $this->actingAs($employee)->postJson('/api/profile/avatar', [
            'photo' => UploadedFile::fake()->create('notes.txt', 10, 'text/plain'),
        ])->assertStatus(422)->assertJsonValidationErrors(['photo']);

        // Upload valid PNG photo
        $uploaded = $this->actingAs($employee)->post('/api/profile/avatar', [
            'photo' => $this->fakePng('me.png'),
        ], ['Accept' => 'application/json'])->assertOk()->json();

        $this->assertNotNull($uploaded['avatar_url']);
        $avatarPath = DB::table('users')->where('id', $employee->id)->value('avatar_path');
        $this->assertNotNull($avatarPath);
        Storage::disk('local')->assertExists($avatarPath);

        // Session & organization chart expose avatar_url
        $this->actingAs($employee)->getJson('/api/session')
            ->assertOk()
            ->assertJsonPath('user.avatar_url', $uploaded['avatar_url']);

        $chartPeople = $this->actingAs($employee)->getJson('/api/organization-chart')->assertOk()->json('people');
        $this->assertSame($uploaded['avatar_url'], $chartPeople[0]['avatar_url']);

        // Authenticated fetch returns the photo; unauthenticated fetch is blocked
        $this->actingAs($employee)->get($uploaded['avatar_url'])->assertOk();
        $this->app['auth']->logout();
        $this->getJson('/api/users/'.$employee->id.'/avatar')->assertUnauthorized();

        // Remove photo cleans storage and DB
        $this->actingAs($employee)->deleteJson('/api/profile/avatar')
            ->assertOk()
            ->assertJsonPath('avatar_url', null);

        Storage::disk('local')->assertMissing($avatarPath);
        $this->actingAs($employee)->get('/api/users/'.$employee->id.'/avatar')->assertNotFound();

        // MD (otherwise read-only) can also upload own profile photo
        $md = User::factory()->create(['system_role' => 'md', 'is_active' => true]);
        $this->actingAs($md)->post('/api/profile/avatar', [
            'photo' => $this->fakePng('md.png'),
        ], ['Accept' => 'application/json'])->assertOk();
    }

    public function test_department_admin_can_upload_and_remove_photo_only_for_own_department(): void
    {
        Storage::fake('local');

        $itDept = $this->department('IT');
        $finDept = $this->department('FIN');

        $superAdmin = User::factory()->create(['system_role' => 'super_admin', 'is_active' => true]);
        $deptAdmin = User::factory()->create(['system_role' => 'dept_admin', 'is_active' => true]);
        $itHof = User::factory()->create(['system_role' => 'member', 'is_active' => true]);
        $finUser = User::factory()->create(['system_role' => 'member', 'is_active' => true]);

        $this->membership($deptAdmin, $itDept, 'employee');
        $this->membership($itHof, $itDept, 'hof');
        $this->membership($finUser, $finDept, 'employee');

        // Dept admin uploads photo for IT HOF (in scope)
        $res = $this->actingAs($deptAdmin)->post('/api/admin/users/'.$itHof->id.'/avatar', [
            'photo' => $this->fakePng('hof.png'),
        ], ['Accept' => 'application/json'])->assertOk()->json();

        $this->assertNotNull($res['avatar_url']);

        // Workspace returns avatar_url on both users and department_summaries heads
        $workspace = $this->actingAs($deptAdmin)->getJson('/api/admin/workspace')->assertOk()->json();
        $this->assertSame($res['avatar_url'], $workspace['department_summaries'][$itDept]['heads'][0]['avatar_url']);

        // Dept admin blocked from uploading/removing photos for other department or super admin
        $this->actingAs($deptAdmin)->post('/api/admin/users/'.$finUser->id.'/avatar', [
            'photo' => $this->fakePng('fin.png'),
        ], ['Accept' => 'application/json'])->assertForbidden();

        $this->actingAs($deptAdmin)->post('/api/admin/users/'.$superAdmin->id.'/avatar', [
            'photo' => $this->fakePng('admin.png'),
        ], ['Accept' => 'application/json'])->assertForbidden();

        // Dept admin removes IT HOF photo
        $this->actingAs($deptAdmin)->deleteJson('/api/admin/users/'.$itHof->id.'/avatar')
            ->assertOk()
            ->assertJsonPath('avatar_url', null);

        // Super admin can upload photo for any department's user
        $this->actingAs($superAdmin)->post('/api/admin/users/'.$finUser->id.'/avatar', [
            'photo' => $this->fakePng('fin-ok.png'),
        ], ['Accept' => 'application/json'])->assertOk();
    }
}
