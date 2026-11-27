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

    public function test_shared_manager_kpis_and_individual_employee_split_submissions_and_deductions(): void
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

        foreach ([$mgr1, $mgr2, $mgr3] as $mgr) {
            $ws = $this->actingAs($mgr)->getJson('/api/delivery/workspace')->assertOk()->json();
            $this->assertNotEmpty($ws['delegated_kpis']);
            $this->assertNotEmpty($ws['managed']);
            $this->assertEqualsCanonicalizing([$mgr1->id, $mgr2->id, $mgr3->id], $ws['managed'][0]['co_owner_ids']);

            $sc = $this->actingAs($mgr)->getJson("/api/scorecard/{$mgr->id}/2026")->assertOk()->json();
            $this->assertEquals('Finance', $sc['rows'][0]['balance_scorecard']);
        }

        // 2. Manager 1 splits the Finance delivery activity across 2 direct Engineers (engA 50%, engB 50%)
        $finAssignment = DB::table('work_assignments')->where('plan_id', $planId)->where('activity_code', 'ACT-FIN-1')->first();
        $this->actingAs($mgr1)->postJson("/api/delivery/assignments/{$finAssignment->id}/co-owners", [
            'version' => $finAssignment->version,
            'assignee_ids' => [$engA->id, $engB->id],
        ])->assertOk();

        // Each engineer gets their OWN distinct 50% task!
        $wsA = $this->actingAs($engA)->getJson('/api/delivery/workspace')->assertOk()->json();
        $wsB = $this->actingAs($engB)->getJson('/api/delivery/workspace')->assertOk()->json();
        $this->assertCount(1, $wsA['tasks']);
        $this->assertCount(1, $wsB['tasks']);
        $taskAId = $wsA['tasks'][0]['id'];
        $taskBId = $wsB['tasks'][0]['id'];
        $this->assertNotEquals($taskAId, $taskBId);
        $this->assertEquals(0.5, (float) $wsA['tasks'][0]['weight']);
        $this->assertEquals(0.5, (float) $wsB['tasks'][0]['weight']);

        // engA CANNOT submit engB's task!
        $this->actingAs($engA)->postJson("/api/delivery/tasks/{$taskBId}/submit", [
            'version' => $wsB['tasks'][0]['version'],
            'evidence' => 'Unauthorized submission attempt',
        ])->assertForbidden();

        // engB submits ONLY their own task with PDF attachment
        $pdf = UploadedFile::fake()->create('spec-signoff.pdf', 50, 'application/pdf');
        $this->actingAs($engB)->post("/api/delivery/tasks/{$taskBId}/submit", [
            'version' => $wsB['tasks'][0]['version'],
            'evidence' => 'Completed Engineer Beta portion of procurement specifications.',
            'attachments' => [$pdf],
        ], ['Accept' => 'application/json'])->assertOk();

        // Supervisor (mgr1) can download engB's attachment, and approves engB at 80%
        $subB = DB::table('task_submissions')->where('task_id', $taskBId)->orderByDesc('id')->first();
        $attId = DB::table('evidence_attachments')->where('attachable_type', 'task_submission')->where('attachable_id', $subB->id)->value('id');
        $this->actingAs($mgr1)->get("/api/attachments/{$attId}")->assertOk();

        $taskBRow = DB::table('delivery_tasks')->find($taskBId);
        $this->actingAs($mgr1)->postJson("/api/delivery/submissions/{$subB->id}/review", [
            'version' => $taskBRow->version,
            'decision' => 'approved',
            'approved_score' => 80,
            'review_note' => 'Good technical specs; minor vendor pricing sheet omitted.',
        ])->assertOk();

        // ONLY engB gets 80%; engA has NOT submitted yet so engA stays 0%; managers get 50%*0 + 50%*80 = 40%!
        $this->assertEquals(0.0, (float) $this->actingAs($engA)->getJson("/api/scorecard/{$engA->id}/2026")->assertOk()->json('summary.overall_confirmed_pct'));
        $this->assertEquals(80.0, (float) $this->actingAs($engB)->getJson("/api/scorecard/{$engB->id}/2026")->assertOk()->json('summary.overall_confirmed_pct'));
        foreach ([$mgr1, $mgr2, $mgr3] as $mgr) {
            $this->assertEquals(40.0, (float) $this->actingAs($mgr)->getJson("/api/scorecard/{$mgr->id}/2026")->assertOk()->json('summary.overall_confirmed_pct'));
        }

        // Now engA submits their own task and gets 100% -> managers rise to 50%*100 + 50%*80 = 90%!
        $taskARow = DB::table('delivery_tasks')->find($taskAId);
        $this->actingAs($engA)->postJson("/api/delivery/tasks/{$taskAId}/submit", [
            'version' => $taskARow->version,
            'evidence' => 'Completed Engineer Alpha portion cleanly.',
        ])->assertOk();
        $subA = DB::table('task_submissions')->where('task_id', $taskAId)->orderByDesc('id')->first();
        $taskARow = DB::table('delivery_tasks')->find($taskAId);
        $this->actingAs($mgr1)->postJson("/api/delivery/submissions/{$subA->id}/review", [
            'version' => $taskARow->version,
            'decision' => 'approved',
            'approved_score' => 100,
        ])->assertOk();

        $this->assertEquals(100.0, (float) $this->actingAs($engA)->getJson("/api/scorecard/{$engA->id}/2026")->assertOk()->json('summary.overall_confirmed_pct'));
        $this->assertEquals(80.0, (float) $this->actingAs($engB)->getJson("/api/scorecard/{$engB->id}/2026")->assertOk()->json('summary.overall_confirmed_pct'));
        foreach ([$mgr1, $mgr2, $mgr3] as $mgr) {
            $this->assertEquals(90.0, (float) $this->actingAs($mgr)->getJson("/api/scorecard/{$mgr->id}/2026")->assertOk()->json('summary.overall_confirmed_pct'));
        }

        // 3. HOF directly splits 1 Operational/SLA activity across BOTH engA (50%) & engB (50%) -> both start at 100%
        $this->actingAs($hof)->postJson('/api/hof/assignments', [
            'plan_id' => $planId,
            'activity_code' => 'ACT-LAN-1',
            'source_revision' => 2,
            'version' => 0,
            'assignee_ids' => [$engA->id, $engB->id],
        ])->assertOk();

        $opsAssignment = DB::table('work_assignments')->where('plan_id', $planId)->where('activity_code', 'ACT-LAN-1')->first();
        $this->assertEquals(100.0, (float) $opsAssignment->confirmed_progress);
        $opsTaskA = DB::table('delivery_tasks')->where('assignment_id', $opsAssignment->id)->where('assignee_id', $engA->id)->where('is_active', true)->first();
        $opsTaskB = DB::table('delivery_tasks')->where('assignment_id', $opsAssignment->id)->where('assignee_id', $engB->id)->where('is_active', true)->first();
        $this->assertNotNull($opsTaskA);
        $this->assertNotNull($opsTaskB);
        $this->assertNotEquals($opsTaskA->id, $opsTaskB->id);

        // Supervisor deducts -20% ONLY from engA (engB did their job properly and must NOT lose any %!)
        $this->actingAs($mgr1)->postJson('/api/incidents/direct-deduction', [
            'work_assignment_id' => $opsAssignment->id,
            'target_task_id' => $opsTaskA->id,
            'title' => 'Core switch outage during Engineer Alpha shift',
            'deduction_pct' => 20,
            'deduction_reason' => 'Delayed failover response during Engineer Alpha shift.',
        ])->assertCreated();

        // ACT-LAN-1 rolls up to 50%*80% + 50%*100% = 90%
        $this->assertEquals(80.0, (float) DB::table('delivery_tasks')->where('id', $opsTaskA->id)->value('confirmed_progress'));
        $this->assertEquals(100.0, (float) DB::table('delivery_tasks')->where('id', $opsTaskB->id)->value('confirmed_progress'));
        $this->assertEquals(90.0, (float) DB::table('work_assignments')->where('id', $opsAssignment->id)->value('confirmed_progress'));

        // Check individual Scorecards + HOF Scorecard:
        // engA: 50% Finance (100%) + 50% Ops (80%) = 90.0%
        // engB: 50% Finance (80%) + 50% Ops (100%) = 90.0%
        // HOF:  50% Finance (90%) + 50% Ops (90%) = 90.0% (ZERO double-counting!)
        $this->assertEquals(90.0, (float) $this->actingAs($engA)->getJson("/api/scorecard/{$engA->id}/2026")->assertOk()->json('summary.overall_confirmed_pct'));
        $this->assertEquals(90.0, (float) $this->actingAs($engB)->getJson("/api/scorecard/{$engB->id}/2026")->assertOk()->json('summary.overall_confirmed_pct'));
        $this->assertEquals(90.0, (float) $this->actingAs($hof)->getJson("/api/scorecard/{$hof->id}/2026")->assertOk()->json('summary.overall_confirmed_pct'));
    }
}
