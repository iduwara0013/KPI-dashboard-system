<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class DepartmentAdminTest extends TestCase
{
    use RefreshDatabase;

    private function superAdmin(): User
    {
        return User::factory()->create(['system_role' => 'super_admin', 'is_active' => true]);
    }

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

    public function test_super_admin_creates_dept_admin_and_workspace_is_scoped_with_company_summaries(): void
    {
        $superAdmin = $this->superAdmin();
        $itDept = $this->department('IT');
        $finDept = $this->department('FIN');

        $itMember = User::factory()->create(['system_role' => 'member', 'is_active' => true]);
        $finHof = User::factory()->create(['name' => 'Finance HOF', 'system_role' => 'member', 'is_active' => true]);
        $this->membership($itMember, $itDept, 'employee');
        $this->membership($finHof, $finDept, 'hof');

        // Dept admin requires at least one department
        $this->actingAs($superAdmin)->postJson('/api/admin/users', [
            'name' => 'IT Dept Admin', 'email' => 'itadmin@example.test', 'employee_number' => 'DADMIN1',
            'designation' => 'Department Admin', 'system_role' => 'dept_admin', 'is_active' => true,
            'password' => 'StrongPass123!', 'memberships' => [],
        ])->assertStatus(422)->assertJsonValidationErrors(['memberships']);

        // Create IT Department Admin
        $created = $this->actingAs($superAdmin)->postJson('/api/admin/users', [
            'name' => 'IT Dept Admin', 'email' => 'itadmin@example.test', 'employee_number' => 'DADMIN1',
            'designation' => 'Department Admin', 'system_role' => 'dept_admin', 'is_active' => true,
            'password' => 'StrongPass123!',
            'memberships' => [['department_id' => $itDept, 'responsibility_title' => 'IT Admin']],
        ])->assertCreated()->json('user');

        $deptAdmin = User::findOrFail($created['id']);

        $workspace = $this->actingAs($deptAdmin)->getJson('/api/admin/workspace')->assertOk()->json();

        $this->assertFalse($workspace['is_super_admin']);
        $this->assertSame([$itDept], $workspace['managed_department_ids']);
        // Both departments returned for Company Structure overview
        $this->assertCount(2, $workspace['departments']);
        // Safe summary for Finance shows its HOF & member count without leaking Finance user records
        $this->assertSame(1, $workspace['department_summaries'][$finDept]['member_count']);
        $this->assertSame('Finance HOF', $workspace['department_summaries'][$finDept]['heads'][0]['name']);
        // Users list only includes IT member + self (never Finance HOF or Super Admin)
        $userIds = collect($workspace['users'])->pluck('id')->all();
        $this->assertContains($itMember->id, $userIds);
        $this->assertContains($deptAdmin->id, $userIds);
        $this->assertNotContains($finHof->id, $userIds);
        $this->assertNotContains($superAdmin->id, $userIds);
    }

    public function test_dept_admin_can_manage_members_plan_editors_and_delete_within_own_department_only(): void
    {
        $superAdmin = $this->superAdmin();
        $itDept = $this->department('IT');
        $finDept = $this->department('FIN');

        $deptAdmin = User::factory()->create(['system_role' => 'dept_admin', 'is_active' => true]);
        $this->membership($deptAdmin, $itDept, 'employee');

        $finUser = User::factory()->create(['system_role' => 'member', 'is_active' => true]);
        $this->membership($finUser, $finDept, 'employee');

        $sharedUser = User::factory()->create(['system_role' => 'member', 'is_active' => true]);
        $this->membership($sharedUser, $itDept, 'employee');
        $this->membership($sharedUser, $finDept, 'employee');

        // Can add a team member & a plan_editor in own department
        $newMemberId = $this->actingAs($deptAdmin)->postJson('/api/admin/users', [
            'name' => 'New IT Staff', 'email' => 'newit@example.test', 'employee_number' => 'IT101',
            'designation' => 'Systems Engineer', 'system_role' => 'member', 'is_active' => true,
            'password' => 'Secret123!',
            'memberships' => [['department_id' => $itDept, 'responsibility_title' => 'Systems Engineer']],
        ])->assertCreated()->json('user.id');

        $newEditorId = $this->actingAs($deptAdmin)->postJson('/api/admin/users', [
            'name' => 'IT Plan Editor', 'email' => 'iteditor@example.test', 'employee_number' => 'IT102',
            'designation' => 'Planning Officer', 'system_role' => 'plan_editor', 'is_active' => true,
            'password' => 'Secret123!',
            'memberships' => [['department_id' => $itDept, 'responsibility_title' => '']],
        ])->assertCreated()->json('user.id');

        // Cannot escalate roles to super_admin, dept_admin, or md
        foreach (['super_admin', 'dept_admin', 'md'] as $blockedRole) {
            $this->actingAs($deptAdmin)->postJson('/api/admin/users', [
                'name' => 'Blocked Role', 'email' => $blockedRole.'@example.test', 'employee_number' => 'BLK_'.$blockedRole,
                'designation' => 'Test', 'system_role' => $blockedRole, 'is_active' => true,
                'password' => 'Secret123!',
                'memberships' => $blockedRole === 'md' ? [] : [['department_id' => $itDept]],
            ])->assertStatus(422);
        }

        // Cannot assign a user to another department
        $this->actingAs($deptAdmin)->postJson('/api/admin/users', [
            'name' => 'Wrong Dept', 'email' => 'wrong@example.test', 'employee_number' => 'WRG01',
            'designation' => 'Test', 'system_role' => 'member', 'is_active' => true,
            'password' => 'Secret123!',
            'memberships' => [['department_id' => $finDept]],
        ])->assertStatus(422);

        // Cannot edit or delete users in another department or super_admin
        $this->actingAs($deptAdmin)->putJson('/api/admin/users/'.$finUser->id, [
            'name' => 'Tampered', 'email' => $finUser->email, 'employee_number' => $finUser->employee_number,
            'designation' => 'Tampered', 'system_role' => 'member', 'is_active' => true,
            'memberships' => [['department_id' => $itDept]],
        ])->assertForbidden();
        $this->actingAs($deptAdmin)->deleteJson('/api/admin/users/'.$finUser->id)->assertForbidden();
        $this->actingAs($deptAdmin)->deleteJson('/api/admin/users/'.$superAdmin->id)->assertForbidden();

        // Editing a shared multi-department user preserves their unmanaged department membership,
        // and deleting them is blocked for dept_admin
        $this->actingAs($deptAdmin)->putJson('/api/admin/users/'.$sharedUser->id, [
            'name' => 'Updated Shared', 'email' => $sharedUser->email, 'employee_number' => $sharedUser->employee_number,
            'designation' => 'Lead Engineer', 'system_role' => 'member', 'is_active' => true,
            'memberships' => [['department_id' => $itDept, 'responsibility_title' => 'Lead']],
        ])->assertOk();
        $this->assertDatabaseHas('department_memberships', ['user_id' => $sharedUser->id, 'department_id' => $finDept]);
        $this->actingAs($deptAdmin)->deleteJson('/api/admin/users/'.$sharedUser->id)->assertForbidden();

        // Can delete users belonging strictly to own department
        $this->actingAs($deptAdmin)->deleteJson('/api/admin/users/'.$newMemberId)->assertOk();
        $this->actingAs($deptAdmin)->deleteJson('/api/admin/users/'.$newEditorId)->assertOk();
        $this->assertDatabaseMissing('users', ['id' => $newMemberId]);
        $this->assertDatabaseMissing('users', ['id' => $newEditorId]);

        // Cannot create, edit, or delete departments
        $this->actingAs($deptAdmin)->postJson('/api/admin/departments', [
            'name' => 'HR', 'code' => 'HR', 'color' => '#23796b', 'is_active' => true,
        ])->assertForbidden();
        $this->actingAs($deptAdmin)->putJson('/api/admin/departments/'.$itDept, [
            'name' => 'IT Renamed', 'code' => 'IT', 'color' => '#23796b', 'is_active' => true,
        ])->assertForbidden();
        $this->actingAs($deptAdmin)->deleteJson('/api/admin/departments/'.$itDept)->assertForbidden();
    }

    public function test_dept_admin_can_manage_reporting_only_for_own_department(): void
    {
        $itDept = $this->department('IT');
        $finDept = $this->department('FIN');

        $deptAdmin = User::factory()->create(['system_role' => 'dept_admin', 'is_active' => true]);
        $this->membership($deptAdmin, $itDept, 'employee');

        $itHof = User::factory()->create(['system_role' => 'member', 'is_active' => true]);
        $itEmp = User::factory()->create(['system_role' => 'member', 'is_active' => true]);
        $this->membership($itHof, $itDept, 'employee');
        $this->membership($itEmp, $itDept, 'employee');

        $finEmp = User::factory()->create(['system_role' => 'member', 'is_active' => true]);
        $this->membership($finEmp, $finDept, 'employee');

        // Can update reporting structure in own department (IT)
        $this->actingAs($deptAdmin)->putJson("/api/admin/departments/{$itDept}/reporting", [
            'changes' => [
                [
                    'user_id' => $itHof->id, 'manager_ids' => [], 'expected_manager_ids' => [],
                    'responsibility' => 'hof', 'expected_responsibility' => 'employee',
                ],
                [
                    'user_id' => $itEmp->id, 'manager_ids' => [$itHof->id], 'expected_manager_ids' => [],
                    'responsibility' => 'employee', 'expected_responsibility' => 'employee',
                ],
            ],
        ])->assertOk();

        $this->assertDatabaseHas('department_memberships', ['user_id' => $itHof->id, 'department_id' => $itDept, 'responsibility' => 'hof']);
        $this->assertDatabaseHas('reporting_relationships', ['department_id' => $itDept, 'user_id' => $itEmp->id, 'manager_id' => $itHof->id]);

        // Blocked from editing reporting structure of another department (FIN)
        $this->actingAs($deptAdmin)->putJson("/api/admin/departments/{$finDept}/reporting", [
            'changes' => [
                [
                    'user_id' => $finEmp->id, 'manager_ids' => [], 'expected_manager_ids' => [],
                    'responsibility' => 'hof', 'expected_responsibility' => 'employee',
                ],
            ],
        ])->assertForbidden();
    }
}
