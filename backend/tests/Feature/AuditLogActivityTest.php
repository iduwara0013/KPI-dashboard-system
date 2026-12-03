<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class AuditLogActivityTest extends TestCase
{
    use RefreshDatabase;

    public function test_super_admin_can_paginate_and_filter_all_time_audit_history(): void
    {
        $this->seed();
        $admin = User::where('system_role', 'super_admin')->firstOrFail();

        $oldId = DB::table('admin_activity')->insertGetId([
            'actor_id' => $admin->id,
            'action' => 'plan.created',
            'subject' => 'PLAN-2025-OLD',
            'created_at' => '2025-01-15 09:00:00',
        ]);
        $recent1 = DB::table('admin_activity')->insertGetId([
            'actor_id' => $admin->id,
            'action' => 'plan.removed',
            'subject' => 'PLAN-2026-16645',
            'created_at' => now()->subHours(2),
        ]);
        $recent2 = DB::table('admin_activity')->insertGetId([
            'actor_id' => null,
            'action' => 'passwords.initialized',
            'subject' => 'System bootstrap',
            'created_at' => now()->subMinutes(10),
        ]);

        // Page 1 with limit 2 returns newest 2 and indicates more rows exist.
        $page1 = $this->actingAs($admin)->getJson('/api/admin/activity?range=all&limit=2')
            ->assertOk()
            ->assertJsonPath('has_more', true);

        $ids1 = collect($page1->json('items'))->pluck('id')->all();
        $this->assertSame([$recent2, $recent1], $ids1);
        $this->assertGreaterThanOrEqual(3, $page1->json('total_all'));

        // Page 2 using before_id cursor fetches older historical entries.
        $nextCursor = $page1->json('next_before_id');
        $page2 = $this->actingAs($admin)->getJson('/api/admin/activity?range=all&limit=50&before_id='.$nextCursor)
            ->assertOk();
        $this->assertContains($oldId, collect($page2->json('items'))->pluck('id')->all());

        // Custom date range isolates 2025 historical event cleanly.
        $custom = $this->actingAs($admin)->getJson('/api/admin/activity?range=custom&from=2025-01-01&to=2025-01-31')
            ->assertOk();
        $this->assertSame([$oldId], collect($custom->json('items'))->pluck('id')->all());

        // Search finds specific Plan ID across all-time history.
        $search = $this->actingAs($admin)->getJson('/api/admin/activity?range=all&q=16645')
            ->assertOk();
        $this->assertSame([$recent1], collect($search->json('items'))->pluck('id')->all());

        // Actor filter supports System (null actor_id).
        $systemOnly = $this->actingAs($admin)->getJson('/api/admin/activity?range=all&actor=System')
            ->assertOk();
        $this->assertContains($recent2, collect($systemOnly->json('items'))->pluck('id')->all());
        $this->assertNotContains($recent1, collect($systemOnly->json('items'))->pluck('id')->all());
    }

    public function test_department_admin_sees_only_own_audit_history(): void
    {
        $this->seed();
        $admin = User::where('system_role', 'super_admin')->firstOrFail();
        $dept = DB::table('departments')->where('code', 'IT')->value('id');
        $deptAdmin = User::create([
            'name' => 'IS Dept Admin',
            'email' => 'is.audit.admin@cpstl.lk',
            'employee_number' => 'ISADM99',
            'designation' => 'Department Admin',
            'system_role' => 'dept_admin',
            'is_active' => true,
            'password' => 'secret123',
        ]);
        DB::table('department_memberships')->insert([
            'user_id' => $deptAdmin->id,
            'department_id' => $dept,
            'responsibility' => 'employee',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $superRow = DB::table('admin_activity')->insertGetId([
            'actor_id' => $admin->id,
            'action' => 'department.created',
            'subject' => 'Super Admin Secret Dept',
            'created_at' => now(),
        ]);
        $ownRow = DB::table('admin_activity')->insertGetId([
            'actor_id' => $deptAdmin->id,
            'action' => 'user.updated',
            'subject' => 'IS Staff Member',
            'created_at' => now(),
        ]);

        $res = $this->actingAs($deptAdmin)->getJson('/api/admin/activity?range=all')
            ->assertOk();

        $ids = collect($res->json('items'))->pluck('id')->all();
        $this->assertContains($ownRow, $ids);
        $this->assertNotContains($superRow, $ids);
    }
}
