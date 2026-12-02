<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class AccessMatrixTest extends TestCase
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

    public function test_super_admin_can_instantly_toggle_multi_roles_and_features_with_backend_enforcement(): void
    {
        $superAdmin = User::factory()->create(['system_role' => 'super_admin', 'is_active' => true]);
        $dept = $this->department('IT');
        $employee = User::factory()->create(['system_role' => 'member', 'is_active' => true]);
        $this->membership($employee, $dept, 'employee');

        // Baseline: employee cannot access planning, admin, or TV display, but CAN access extra-work & scorecard
        $this->actingAs($employee)->getJson('/api/planning/workspace')->assertForbidden();
        $this->actingAs($employee)->getJson('/api/admin/workspace')->assertForbidden();
        $this->actingAs($employee)->getJson('/api/display/workspace')->assertForbidden();
        $this->actingAs($employee)->getJson('/api/extra-work/workspace')->assertOk();
        $this->actingAs($employee)->getJson('/api/scorecard/'.$employee->id.'/2026')->assertOk();

        // Super Admin ticks Plan Editor + Dept Admin + TV Display for employee (multi-role!)
        $this->actingAs($superAdmin)->patchJson('/api/admin/access-matrix/'.$employee->id, [
            'key' => 'plan_editor', 'enabled' => true,
        ])->assertOk()->assertJsonPath('access.plan_editor', true)->assertJsonPath('access.employee', true);

        $this->actingAs($superAdmin)->patchJson('/api/admin/access-matrix/'.$employee->id, [
            'key' => 'dept_admin', 'enabled' => true,
        ])->assertOk()->assertJsonPath('access.dept_admin', true);

        $this->actingAs($superAdmin)->patchJson('/api/admin/access-matrix/'.$employee->id, [
            'key' => 'tv_display', 'enabled' => true,
        ])->assertOk()->assertJsonPath('access.tv_display', true);

        // Employee NOW has Planning, Scoped Dept Admin, TV Display, AND still has their own Delivery workspace!
        $this->actingAs($employee)->getJson('/api/planning/workspace')->assertOk();
        $this->actingAs($employee)->getJson('/api/admin/workspace')->assertOk()->assertJsonPath('is_super_admin', false);
        $this->actingAs($employee)->getJson('/api/display/workspace')->assertOk();
        $this->actingAs($employee)->getJson('/api/delivery/workspace')->assertOk();

        // Super Admin unticks Extra Work and Scorecard PDF -> immediately blocked (403)
        $this->actingAs($superAdmin)->patchJson('/api/admin/access-matrix/'.$employee->id, [
            'key' => 'extra_work', 'enabled' => false,
        ])->assertOk()->assertJsonPath('access.extra_work', false);

        $this->actingAs($superAdmin)->patchJson('/api/admin/access-matrix/'.$employee->id, [
            'key' => 'scorecard', 'enabled' => false,
        ])->assertOk()->assertJsonPath('access.scorecard', false);

        $this->actingAs($employee)->getJson('/api/extra-work/workspace')->assertForbidden();
        $this->actingAs($employee)->getJson('/api/scorecard/'.$employee->id.'/2026')->assertForbidden();

        // Super Admin cannot untick own super_admin access
        $this->actingAs($superAdmin)->patchJson('/api/admin/access-matrix/'.$superAdmin->id, [
            'key' => 'super_admin', 'enabled' => false,
        ])->assertStatus(422);
    }

    public function test_department_admin_can_toggle_roles_and_features_only_for_own_department_and_cannot_touch_super_roles(): void
    {
        $superAdmin = User::factory()->create(['system_role' => 'super_admin', 'is_active' => true]);
        $itDept = $this->department('IT');
        $finDept = $this->department('FIN');

        $deptAdmin = User::factory()->create(['system_role' => 'dept_admin', 'is_active' => true]);
        $itStaff = User::factory()->create(['system_role' => 'member', 'is_active' => true]);
        $itSubordinate = User::factory()->create(['system_role' => 'member', 'is_active' => true]);
        $finStaff = User::factory()->create(['system_role' => 'member', 'is_active' => true]);

        $this->membership($deptAdmin, $itDept, 'employee');
        $this->membership($itStaff, $itDept, 'employee');
        $this->membership($itSubordinate, $itDept, 'employee');
        $this->membership($finStaff, $finDept, 'employee');

        // Dept Admin can grant Plan Editor, promote to Manager, and disable Incidents for IT staff
        $this->actingAs($deptAdmin)->patchJson('/api/admin/access-matrix/'.$itStaff->id, [
            'key' => 'plan_editor', 'enabled' => true,
        ])->assertOk()->assertJsonPath('access.plan_editor', true);

        $this->actingAs($deptAdmin)->patchJson('/api/admin/access-matrix/'.$itStaff->id, [
            'key' => 'manager', 'enabled' => true, 'department_id' => $itDept,
        ])->assertOk()->assertJsonPath('access.manager', true);

        $this->actingAs($deptAdmin)->patchJson('/api/admin/access-matrix/'.$itStaff->id, [
            'key' => 'incidents', 'enabled' => false,
        ])->assertOk()->assertJsonPath('access.incidents', false);

        $this->actingAs($itStaff)->getJson('/api/incidents/workspace')->assertForbidden();

        // Direct-report safety rule: once itSubordinate reports to itStaff, cannot demote itStaff back to Employee
        DB::table('reporting_relationships')->insert([
            'department_id' => $itDept, 'user_id' => $itSubordinate->id, 'manager_id' => $itStaff->id,
            'created_at' => now(), 'updated_at' => now(),
        ]);
        $this->actingAs($deptAdmin)->patchJson('/api/admin/access-matrix/'.$itStaff->id, [
            'key' => 'employee', 'enabled' => true, 'department_id' => $itDept,
        ])->assertStatus(422);

        // Dept Admin blocked from Super Admin / Dept Admin / MD toggles
        foreach (['super_admin', 'dept_admin', 'md'] as $lockedKey) {
            $this->actingAs($deptAdmin)->patchJson('/api/admin/access-matrix/'.$itStaff->id, [
                'key' => $lockedKey, 'enabled' => true,
            ])->assertForbidden();
        }

        // Dept Admin blocked from toggling users in another department or super admin
        $this->actingAs($deptAdmin)->patchJson('/api/admin/access-matrix/'.$finStaff->id, [
            'key' => 'plan_editor', 'enabled' => true,
        ])->assertForbidden();
        $this->actingAs($deptAdmin)->patchJson('/api/admin/access-matrix/'.$superAdmin->id, [
            'key' => 'tv_display', 'enabled' => false,
        ])->assertForbidden();
    }
}
