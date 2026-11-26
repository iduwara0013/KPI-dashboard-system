<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class SharedCoOwnerAssignmentTest extends TestCase
{
    use RefreshDatabase;

    public function test_shared_balanced_scorecard_kpi_and_activity_co_owners_share_score_without_double_counting(): void
    {
        Storage::fake('local');
        $this->seed();

        $dept = (int) DB::table('departments')->where('code', 'IT')->value('id');
        $hof = User::where('employee_number', 'EMP001')->firstOrFail();
        $mgr1 = User::where('employee_number', 'EMP004')->firstOrFail();
        $editor = User::where('employee_number', 'EMP011')->firstOrFail();
        $this->grantPlanningDepartments($editor, [$dept]);

        $mgr2 = User::factory()->create(['name' => 'Manager Two', 'employee_number' => 'MGR202', 'designation' => 'Deputy Manager', 'system_role' => 'member', 'is_active' => true]);
        $mgr3 = User::factory()->create(['name' => 'Manager Three', 'employee_number' => 'MGR303', 'designation' => 'Deputy Manager', 'system_role' => 'member', 'is_active' => true]);
        $engA = User::factory()->create(['name' => 'Engineer Alpha', 'employee_number' => 'ENG401', 'designation' => 'Systems Engineer', 'system_role' => 'member', 'is_active' => true]);
        $engB = User::factory()->create(['name' => 'Engineer Beta', 'employee_number' => 'ENG402', 'designation' => 'Systems Engineer', 'system_role' => 'member', 'is_active' => true]);

        DB::table('department_memberships')->insert([
            ['user_id' => $mgr2->id, 'department_id' => $dept, 'responsibility' => 'manager', 'responsibility_title' => 'Deputy Manager', 'created_at' => now(), 'updated_at' => now()],
            ['user_id' => $mgr3->id, 'department_id' => $dept, 'responsibility' => 'manager', 'responsibility_title' => 'Deputy Manager', 'created_at' => now(), 'updated_at' => now()],
            ['user_id' => $engA->id, 'department_id' => $dept, 'responsibility' => 'employee', 'responsibility_title' => 'Systems Engineer', 'created_at' => now(), 'updated_at' => now()],
            ['user_id' => $engB->id, 'department_id' => $dept, 'responsibility' => 'employee', 'responsibility_title' => 'Systems Engineer', 'created_at' => now(), 'updated_at' => now()],
        ]);
        DB::table('reporting_relationships')->insert([
            ['department_id' => $dept, 'user_id' => $mgr2->id, 'manager_id' => $hof->id, 'created_at' => now(), 'updated_at' => now()],
            ['department_id' => $dept, 'user_id' => $mgr3->id, 'manager_id' => $hof->id, 'created_at' => now(), 'updated_at' => now()],
            ['department_id' => $dept, 'user_id' => $engA->id, 'manager_id' => $mgr1->id, 'created_at' => now(), 'updated_at' => now()],
            ['department_id' => $dept, 'user_id' => $engB->id, 'manager_id' => $mgr1->id, 'created_at' => now(), 'updated_at' => now()],
        ]);

        // Create and publish a plan with Finance Balanced Scorecard (50%) and Internal Processes (50%)
        $planId = $this->actingAs($editor)->postJson('/api/planning/plans', [
            'code' => 'CO-IT-2026',
            'title' => 'Shared Scorecard Plan 2026',
            'owner_id' => $hof->id,
            'year' => 2026,
            'kpas' => [
                [
                    'code' => 'KPA-FIN',
                    'title' => 'Capital Budget Utilization',
                    'category' => 'Finance',
                    'department_id' => $dept,
                    'weight' => 0.5,
                    'kpis' => [
                        [
                            'code' => 'KPI-CAPEX',
                            'title' => 'Capital Budget Utilization Rate',
                            'weight' => 1.0,
                            'target_value' => 95,
                            'target_unit' => 'percent',
                            'frequency' => 'Monthly',
                            'direction' => 'higher',
                            'activities' => [
                                ['code' => 'ACT-FIN-1', 'title' => 'Prepare annual procurement specifications', 'weight' => 1.0, 'execution_mode' => 'delivery'],
                            ],
                        ],
                    ],
                ],
                [
                    'code' => 'KPA-OPS',
                    'title' => 'Network Reliability',
                    'category' => 'Internal Processes',
                    'department_id' => $dept,
                    'weight' => 0.5,
                    'kpis' => [
                        [
                            'code' => 'KPI-LAN',
                            'title' => 'Core LAN Availability',
                            'weight' => 1.0,
                            'target_value' => 99.5,
                            'target_unit' => 'percent',
                            'frequency' => 'Monthly',
                            'direction' => 'higher',
                            'activities' => [
                                ['code' => 'ACT-LAN-1', 'title' => 'Monitor LAN switches and routers', 'weight' => 1.0, 'execution_mode' => 'operational', 'sla_hours' => 4],
                            ],
                        ],
                    ],
                ],
            ],
        ])->assertCreated()->json('id');

        $this->actingAs($editor)->postJson("/api/planning/plans/{$planId}/publish", ['revision' => 1])->assertOk();

        // 1. HOF assigns entire Finance Balanced Scorecard to 3 Managers (mgr1, mgr2, mgr3)
        $this->actingAs($hof)->postJson('/api/hof/kpa-assignments', [
            'plan_id' => $planId,
            'category' => 'Finance',
            'source_revision' => 2,
            'assignee_ids' => [$mgr1->id, $mgr2->id, $mgr3->id],
            'due_date' => '2026-12-31',
        ])->assertOk();

        // All 3 managers see the Finance KPI & Activity in Delivery + Scorecard PDF
        foreach ([$mgr1, $mgr2, $mgr3] as $mgr) {
            $ws = $this->actingAs($mgr)->getJson('/api/delivery/workspace')->assertOk()->json();
            $this->assertNotEmpty($ws['delegated_kpis']);
            $this->assertNotEmpty($ws['managed']);
            $this->assertEqualsCanonicalizing([$mgr1->id, $mgr2->id, $mgr3->id], $ws['managed'][0]['co_owner_ids']);

            $sc = $this->actingAs($mgr)->getJson("/api/scorecard/{$mgr->id}/2026")->assertOk()->json();
            $this->assertEquals('Finance', $sc['rows'][0]['balance_scorecard']);
        }

        // 2. Manager 1 shares the Finance delivery activity among 2 direct Engineers (engA & engB)
        $finAssignment = DB::table('work_assignments')->where('plan_id', $planId)->where('activity_code', 'ACT-FIN-1')->first();
        $this->actingAs($mgr1)->postJson("/api/delivery/assignments/{$finAssignment->id}/co-owners", [
            'version' => $finAssignment->version,
            'assignee_ids' => [$engA->id, $engB->id],
        ])->assertOk();

        // Both engA and engB see the shared task in My tasks
        $wsA = $this->actingAs($engA)->getJson('/api/delivery/workspace')->assertOk()->json();
        $wsB = $this->actingAs($engB)->getJson('/api/delivery/workspace')->assertOk()->json();
        $this->assertCount(1, $wsA['tasks']);
        $this->assertCount(1, $wsB['tasks']);
        $sharedTaskId = $wsB['tasks'][0]['id'];
        $this->assertEquals($wsA['tasks'][0]['id'], $sharedTaskId);

        // Secondary co-owner (engB) submits completion with PDF attachment
        $pdf = UploadedFile::fake()->create('spec-signoff.pdf', 50, 'application/pdf');
        $this->actingAs($engB)->post("/api/delivery/tasks/{$sharedTaskId}/submit", [
            'version' => $wsB['tasks'][0]['version'],
            'evidence' => 'Completed procurement specifications jointly with Engineer Alpha.',
            'attachments' => [$pdf],
        ], ['Accept' => 'application/json'])->assertOk();

        // Primary co-owner (engA) can also download the attachment uploaded by engB!
        $sub = DB::table('task_submissions')->where('task_id', $sharedTaskId)->orderByDesc('id')->first();
        $attId = DB::table('evidence_attachments')->where('attachable_type', 'task_submission')->where('attachable_id', $sub->id)->value('id');
        $this->actingAs($engA)->get("/api/attachments/{$attId}")->assertOk();

        // Manager 1 approves at 80% with supervisor reason -> BOTH engA and engB get 80%, AND all 3 managers get 80%!
        $taskRow = DB::table('delivery_tasks')->find($sharedTaskId);
        $this->actingAs($mgr1)->postJson("/api/delivery/submissions/{$sub->id}/review", [
            'version' => $taskRow->version,
            'decision' => 'approved',
            'approved_score' => 80,
            'review_note' => 'Good technical specs; minor vendor pricing sheet omitted.',
        ])->assertOk();

        foreach ([$engA, $engB, $mgr1, $mgr2, $mgr3] as $member) {
            $sc = $this->actingAs($member)->getJson("/api/scorecard/{$member->id}/2026")->assertOk()->json();
            $this->assertEquals(80.0, (float) $sc['summary']['overall_confirmed_pct']);
        }

        // 3. HOF shares 1 Operational/SLA activity directly with BOTH engA & engB -> starts at 100%, deduct -15% -> BOTH drop to 85%!
        $this->actingAs($hof)->postJson('/api/hof/assignments', [
            'plan_id' => $planId,
            'activity_code' => 'ACT-LAN-1',
            'source_revision' => 2,
            'version' => 0,
            'assignee_ids' => [$engA->id, $engB->id],
        ])->assertOk();

        $opsAssignment = DB::table('work_assignments')->where('plan_id', $planId)->where('activity_code', 'ACT-LAN-1')->first();
        $this->assertEquals(100.0, (float) $opsAssignment->confirmed_progress);

        $this->actingAs($mgr1)->postJson('/api/incidents/direct-deduction', [
            'work_assignment_id' => $opsAssignment->id,
            'title' => 'Core switch outage exceeded 4h SLA',
            'deduction_pct' => 15,
            'deduction_reason' => 'Delayed failover response on shared LAN monitoring duty.',
        ])->assertCreated();

        $this->assertEquals(85.0, (float) DB::table('work_assignments')->where('id', $opsAssignment->id)->value('confirmed_progress'));

        // Both engA and engB now have 50% Finance (80%) + 50% Ops (85%) = 82.5% confirmed, and HOF ALSO has 82.5% (ZERO double-counting!)
        foreach ([$engA, $engB, $hof] as $person) {
            $sc = $this->actingAs($person)->getJson("/api/scorecard/{$person->id}/2026")->assertOk()->json();
            $this->assertEquals(82.5, (float) $sc['summary']['overall_confirmed_pct']);
        }
    }
}
