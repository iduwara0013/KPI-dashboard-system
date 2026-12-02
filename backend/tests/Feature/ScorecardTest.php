<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class ScorecardTest extends TestCase
{
    use RefreshDatabase;

    public function test_scorecard_returns_normalized_percentages_completion_and_dynamic_signatories(): void
    {
        $this->seed();

        $department = (int) DB::table('departments')->where('code', 'IT')->value('id');
        $otherDept = (int) DB::table('departments')->where('code', 'DIG')->value('id');

        $md = User::factory()->create(['name' => 'Dr. Managing Director', 'employee_number' => 'MD001', 'designation' => 'Managing Director', 'system_role' => 'md', 'is_active' => true]);
        $hof = User::where('employee_number', 'EMP001')->firstOrFail();
        $manager = User::where('employee_number', 'EMP004')->firstOrFail();
        $editor = User::where('employee_number', 'EMP011')->firstOrFail();
        $this->grantPlanningDepartments($editor, [$department]);

        // Add a 4-level chain: HOF -> Manager -> Sub-Manager -> Employee
        $subManager = User::factory()->create(['name' => 'Head of Data Center', 'employee_number' => 'SUB100', 'designation' => 'Head of Data Center', 'grade' => 'A5', 'system_role' => 'member', 'is_active' => true]);
        $employee = User::factory()->create(['name' => 'Data Center Engineer', 'employee_number' => 'ENG200', 'designation' => 'Systems Engineer', 'grade' => 'A7', 'system_role' => 'member', 'is_active' => true]);
        $outsider = User::factory()->create(['name' => 'Other Department Staff', 'employee_number' => 'OTH300', 'designation' => 'Analyst', 'system_role' => 'member', 'is_active' => true]);

        DB::table('department_memberships')->insert([
            ['user_id' => $subManager->id, 'department_id' => $department, 'responsibility' => 'manager', 'responsibility_title' => 'Head of Data Center', 'created_at' => now(), 'updated_at' => now()],
            ['user_id' => $employee->id, 'department_id' => $department, 'responsibility' => 'employee', 'responsibility_title' => 'Systems Engineer', 'created_at' => now(), 'updated_at' => now()],
            ['user_id' => $outsider->id, 'department_id' => $otherDept, 'responsibility' => 'employee', 'responsibility_title' => 'Analyst', 'created_at' => now(), 'updated_at' => now()],
        ]);
        DB::table('reporting_relationships')->insert([
            ['department_id' => $department, 'user_id' => $subManager->id, 'manager_id' => $manager->id, 'created_at' => now(), 'updated_at' => now()],
            ['department_id' => $department, 'user_id' => $employee->id, 'manager_id' => $subManager->id, 'created_at' => now(), 'updated_at' => now()],
        ]);

        $planId = $this->actingAs($editor)->postJson('/api/planning/plans', [
            'code' => 'SC-IT-2026',
            'title' => 'IT Scorecard Plan 2026',
            'owner_id' => $hof->id,
            'year' => 2026,
            'kpas' => [
                [
                    'code' => 'KPA-FIN',
                    'title' => 'Capital Budget Utilization',
                    'category' => 'Finance',
                    'department_id' => $department,
                    'weight' => 0.4,
                    'kpis' => [
                        [
                            'code' => 'KPI-CAPEX',
                            'title' => 'Capital Budget Utilization Rate',
                            'weight' => 1.0,
                            'target_value' => 95,
                            'target_unit' => 'percent',
                            'frequency' => 'Monthly',
                            'direction' => 'higher',
                            'source_document' => "1. Financial Statements\n2. Master Procurement Plan (MPP)",
                            'activities' => [
                                ['code' => 'ACT-PR', 'title' => 'Prepare technical specifications', 'weight' => 0.5],
                                ['code' => 'ACT-PROC', 'title' => 'Coordinate procurement and delivery', 'weight' => 0.5],
                            ],
                        ],
                    ],
                ],
                [
                    'code' => 'KPA-OPS',
                    'title' => 'Data Centre Operations',
                    'category' => 'Internal Processes',
                    'department_id' => $department,
                    'weight' => 0.6,
                    'kpis' => [
                        [
                            'code' => 'KPI-DC',
                            'title' => 'Maintain Data Centre Availability',
                            'weight' => 1.0,
                            'target_value' => 99.5,
                            'target_unit' => 'percent',
                            'frequency' => 'Monthly',
                            'direction' => 'higher',
                            'source_document' => "1. Financial Statements\n2. Master Procurement Plan (MPP)",
                            'activities' => [
                                ['code' => 'ACT-UPS', 'title' => 'Inspect rack equipment and UPS', 'weight' => 1.0],
                            ],
                        ],
                    ],
                ],
            ],
        ])->assertCreated()->json('id');

        $this->actingAs($editor)->postJson('/api/planning/plans/'.$planId.'/publish', ['revision' => 1])->assertOk();

        // HOF delegates KPI-DC to Manager
        $this->actingAs($hof)->postJson('/api/hof/kpi-assignments', [
            'plan_id' => $planId,
            'kpi_code' => 'KPI-DC',
            'source_revision' => 2,
            'version' => 0,
            'assignee_id' => $manager->id,
        ])->assertOk();

        $assignment = DB::table('work_assignments')->where('plan_id', $planId)->where('activity_code', 'ACT-UPS')->first();

        // Manager breaks down 100% to Sub-Manager
        $this->actingAs($manager)->putJson('/api/delivery/assignments/'.$assignment->id.'/tasks', [
            'version' => $assignment->version,
            'tasks' => [
                ['title' => 'Data Center UPS & Rack Operations', 'assignee_id' => $subManager->id, 'weight' => 1.0],
            ],
        ])->assertOk();

        $parentTask = DB::table('delivery_tasks')->where('assignment_id', $assignment->id)->where('assignee_id', $subManager->id)->first();

        // Sub-Manager splits 60% / 40% to Employee
        $this->actingAs($subManager)->putJson('/api/delivery/tasks/'.$parentTask->id.'/tasks', [
            'version' => $parentTask->version,
            'tasks' => [
                ['title' => 'Weekly UPS inspection logs', 'assignee_id' => $employee->id, 'weight' => 0.6],
                ['title' => 'Rack thermal verification', 'assignee_id' => $employee->id, 'weight' => 0.4],
            ],
        ])->assertOk();

        $task1 = DB::table('delivery_tasks')->where('parent_task_id', $parentTask->id)->where('title', 'Weekly UPS inspection logs')->first();
        $this->actingAs($employee)->postJson('/api/delivery/tasks/'.$task1->id.'/submit', [
            'version' => $task1->version,
            'evidence' => 'All UPS inspections completed and logged.',
        ])->assertOk();
        $submission = DB::table('task_submissions')->where('task_id', $task1->id)->orderByDesc('id')->first();
        $task1Version = DB::table('delivery_tasks')->where('id', $task1->id)->value('version');
        $this->actingAs($subManager)->postJson('/api/delivery/submissions/'.$submission->id.'/review', [
            'version' => $task1Version,
            'decision' => 'approved',
        ])->assertOk();

        // 1. Employee scorecard: 100% weight, 60% confirmed, dynamic 4-person signature chain!
        $empRes = $this->actingAs($employee)->getJson('/api/scorecard/'.$employee->id.'/2026')->assertOk()->json();
        $this->assertEquals(100.0, $empRes['summary']['total_weight_pct']);
        $this->assertEquals(60.0, $empRes['summary']['overall_confirmed_pct']);
        $this->assertEquals(2, $empRes['summary']['total_tasks']);
        $this->assertEquals(1, $empRes['summary']['approved_items']);
        $this->assertEquals('Internal Processes', $empRes['rows'][0]['balance_scorecard']);
        $this->assertSame("1. Financial Statements\n2. Master Procurement Plan (MPP)", $empRes['rows'][0]['source_document']);
        $this->assertCount(2, $empRes['rows'][0]['activities']);
        $this->assertEquals(60.0, $empRes['rows'][0]['activities'][0]['within_kpi_pct']);
        $this->assertEquals(40.0, $empRes['rows'][0]['activities'][1]['within_kpi_pct']);

        // Dynamic signatories: Employee -> Sub-Manager -> Manager -> HOF
        $sigIds = array_column($empRes['signatories'], 'user_id');
        $this->assertSame([$employee->id, $subManager->id, $manager->id, $hof->id], $sigIds);

        // 2. HOF scorecard: 2 KPAs (Finance 40%, Internal Processes 60%), confirmed = 60% * 60% = 36%
        $hofRes = $this->actingAs($hof)->getJson('/api/scorecard/'.$hof->id.'/2026')->assertOk()->json();
        $this->assertEquals(2, $hofRes['summary']['total_kpas']);
        $this->assertEquals(2, $hofRes['summary']['total_kpis']);
        $this->assertEquals(100.0, $hofRes['summary']['total_weight_pct']);
        $this->assertEquals(36.0, $hofRes['summary']['overall_confirmed_pct']);
        // HOF dynamic signatories: HOF -> Managing Director
        $this->assertSame([$hof->id, $md->id], array_column($hofRes['signatories'], 'user_id'));

        // 3. Authorization checks
        $this->actingAs($md)->getJson('/api/scorecard/'.$employee->id.'/2026')->assertOk();
        $this->actingAs($manager)->getJson('/api/scorecard/'.$employee->id.'/2026')->assertOk();
        $this->actingAs($editor)->getJson('/api/scorecard/'.$employee->id.'/2026')->assertOk();
        $this->actingAs($editor)->getJson('/api/scorecard/'.$outsider->id.'/2026')->assertForbidden();
        $this->actingAs($outsider)->getJson('/api/scorecard/'.$employee->id.'/2026')->assertForbidden();

        // 4. Extra work appears separately as bonus marks without altering the 100% planned KPI total
        $extraId = DB::table('extra_work_assignments')->insertGetId([
            'owner_id' => $subManager->id,
            'assignee_id' => $employee->id,
            'department_id' => $department,
            'year' => 2026,
            'title' => 'Emergency DR Failover Drill',
            'instructions' => 'Complete failover checklist',
            'priority' => 'high',
            'weight' => 10,
            'due_date' => '2026-12-20',
            'reported_progress' => 100,
            'confirmed_progress' => 80,
            'version' => 1,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        DB::table('extra_work_tasks')->insert([
            'assignment_id' => $extraId,
            'parent_task_id' => null,
            'manager_id' => $subManager->id,
            'assignee_id' => $employee->id,
            'reviewer_id' => $subManager->id,
            'title' => 'Emergency DR Failover Drill',
            'weight' => 1.0,
            'due_date' => '2026-12-20',
            'status' => 'in_progress',
            'reported_progress' => 100,
            'confirmed_progress' => 80,
            'version' => 1,
            'is_active' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $withExtra = $this->actingAs($employee)->getJson('/api/scorecard/'.$employee->id.'/2026')->assertOk()->json();
        $this->assertEquals(100.0, $withExtra['summary']['total_weight_pct']);
        $this->assertEquals(60.0, $withExtra['summary']['overall_confirmed_pct']);
        $this->assertCount(1, $withExtra['extra_work']);
        $this->assertSame('EW-1', $withExtra['extra_work'][0]['ref']);
        $this->assertSame('Emergency DR Failover Drill', $withExtra['extra_work'][0]['title']);
        $this->assertEquals(10.0, $withExtra['extra_work'][0]['weight']);
        $this->assertEquals(80.0, $withExtra['extra_work'][0]['confirmed_progress']);
        $this->assertEquals(8.0, $withExtra['extra_work'][0]['earned_bonus']);
        $this->assertEquals(8.0, $withExtra['extra_work_summary']['earned_bonus']);
    }
}
