<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;
use ZipArchive;

class KpiAlignmentTest extends TestCase
{
    use RefreshDatabase;

    public function test_multi_format_excel_imports_and_auto_activate_on_publish(): void
    {
        $dept = DB::table('departments')->insertGetId([
            'name' => 'Information Technology', 'code' => 'IT', 'color' => '#c5120c', 'is_active' => true,
        ]);
        $editor = User::factory()->create(['system_role' => 'plan_editor', 'is_active' => true]);
        $this->grantPlanningDepartments($editor, [$dept]);
        $supervisor = User::factory()->create(['name' => 'A G L C Wijethunga', 'system_role' => 'member', 'is_active' => true, 'employee_number' => '11473']);
        $ruwan = User::factory()->create(['name' => 'Ruwan Senavirathna', 'system_role' => 'member', 'is_active' => true, 'employee_number' => '17013']);
        $tech = User::factory()->create(['name' => 'K D Rajapaksa', 'system_role' => 'member', 'is_active' => true, 'employee_number' => '17208']);

        DB::table('department_memberships')->insert([
            ['user_id' => $supervisor->id, 'department_id' => $dept, 'responsibility' => 'manager'],
            ['user_id' => $ruwan->id, 'department_id' => $dept, 'responsibility' => 'employee'],
            ['user_id' => $tech->id, 'department_id' => $dept, 'responsibility' => 'employee'],
        ]);
        DB::table('reporting_relationships')->insert([
            ['user_id' => $ruwan->id, 'manager_id' => $supervisor->id, 'department_id' => $dept],
            ['user_id' => $tech->id, 'manager_id' => $supervisor->id, 'department_id' => $dept],
        ]);

        // 1. Ruwan A-H format (blank Employee No:, merged category cell, Source Document in col E)
        $ruwanFile = $this->buildWorkbook('Ruwan', <<<'XML'
            <row r="4"><c r="A4" t="inlineStr"><is><t>KPIs of Network Team 2026</t></is></c></row>
            <row r="6"><c r="A6" t="inlineStr"><is><t>Employee No:</t></is></c></row>
            <row r="9">
              <c r="A9" t="inlineStr"><is><t>Balance Scorecard</t></is></c>
              <c r="B9" t="inlineStr"><is><t>Key Performance Areas</t></is></c>
              <c r="C9" t="inlineStr"><is><t>Ref</t></is></c>
              <c r="D9" t="inlineStr"><is><t>Key Result Indicators</t></is></c>
              <c r="E9" t="inlineStr"><is><t>*Source Document for Evaluation</t></is></c>
              <c r="F9" t="inlineStr"><is><t>Key Activities</t></is></c>
              <c r="G9" t="inlineStr"><is><t>Monitoring Frequency</t></is></c>
              <c r="H9" t="inlineStr"><is><t>Weightage</t></is></c>
            </row>
            <row r="10">
              <c r="A10" t="inlineStr"><is><t>Finance</t></is></c>
              <c r="B10" t="inlineStr"><is><t>Optimize Network Cost Management</t></is></c>
              <c r="C10"><v>1</v></c>
              <c r="D10" t="inlineStr"><is><t>1. Keep telecom bills within budget</t></is></c>
              <c r="E10" t="inlineStr"><is><t>Monthly Telecom Bills</t></is></c>
              <c r="F10" t="inlineStr"><is><t>1. Audit bandwidth usage  2. Optimize links</t></is></c>
              <c r="G10" t="inlineStr"><is><t>Monthly</t></is></c>
              <c r="H10"><v>0.6</v></c>
            </row>
            <row r="11">
              <c r="B11" t="inlineStr"><is><t>Preventive Maintenance</t></is></c>
              <c r="C11"><v>2</v></c>
              <c r="D11" t="inlineStr"><is><t>Zero unplanned network outages</t></is></c>
              <c r="E11" t="inlineStr"><is><t>NOC Uptime Log</t></is></c>
              <c r="F11" t="inlineStr"><is><t>1. Weekly switch inspection</t></is></c>
              <c r="G11" t="inlineStr"><is><t>Quarterly</t></is></c>
              <c r="H11"><v>0.4</v></c>
            </row>
            <row r="12"><c r="B12" t="inlineStr"><is><t>Total</t></is></c><c r="H12"><f>SUM(H10:H11)</f><v>1</v></c></row>
        XML);

        $this->actingAs($editor);
        $ruwanPlanId = $this->post('/api/planning/excel-import', [
            'workbook' => $ruwanFile, 'sheet' => 'Ruwan', 'year' => 2026,
            'department_id' => $dept, 'owner_id' => $ruwan->id, 'save' => '1',
        ], ['Accept' => 'application/json'])->assertCreated()->json('id');

        $this->getJson('/api/planning/plans/'.$ruwanPlanId)->assertOk()
            ->assertJsonPath('plan.kpas.0.category', 'Finance')
            ->assertJsonPath('plan.kpas.1.category', 'Finance') // carried forward from merged cell
            ->assertJsonPath('plan.kpas.0.kpis.0.source_document', 'Monthly Telecom Bills')
            ->assertJsonPath('plan.kpas.0.kpis.0.frequency', 'Monthly')
            ->assertJsonPath('plan.kpas.0.kpis.0.activities.0.weight', 0.5);

        // Publish with auto_activate => automatically creates Ruwan's 3 activities with Wijethunga as reviewer!
        $this->postJson('/api/planning/plans/'.$ruwanPlanId.'/publish', [
            'revision' => 1, 'auto_activate' => true,
        ])->assertOk()->assertJsonPath('auto_activated_count', 3);

        $this->actingAs($ruwan)->getJson('/api/delivery/workspace')->assertOk()
            ->assertJsonCount(0, 'planned_work')
            ->assertJsonCount(3, 'tasks')
            ->assertJsonPath('tasks.0.reviewer_id', $supervisor->id);

        // 2. Wijethunga B-I Source Document format
        $supFile = $this->buildWorkbook('Wijethunga', <<<'XML'
            <row r="1"><c r="E1" t="inlineStr"><is><t>A G L C Wijethunga</t></is></c></row>
            <row r="2"><c r="D2" t="inlineStr"><is><t>EPF</t></is></c><c r="E2" t="inlineStr"><is><t>11473</t></is></c></row>
            <row r="3"><c r="B3" t="inlineStr"><is><t>Head of Datacenter KPI 2026</t></is></c></row>
            <row r="4">
              <c r="B4" t="inlineStr"><is><t>Balance Scorecard</t></is></c>
              <c r="C4" t="inlineStr"><is><t>Key Performance Areas</t></is></c>
              <c r="D4" t="inlineStr"><is><t>Ref</t></is></c>
              <c r="E4" t="inlineStr"><is><t>KPI Measures</t></is></c>
              <c r="F4" t="inlineStr"><is><t>Source Document for Evaluation</t></is></c>
              <c r="G4" t="inlineStr"><is><t>Key Activities</t></is></c>
              <c r="H4" t="inlineStr"><is><t>Monitoring Frequency</t></is></c>
              <c r="I4" t="inlineStr"><is><t>Weightage</t></is></c>
            </row>
            <row r="5">
              <c r="B5" t="inlineStr"><is><t>Finance</t></is></c>
              <c r="C5" t="inlineStr"><is><t>Ensure utilization of Capital Budget allocations</t></is></c>
              <c r="D5"><v>1</v></c>
              <c r="E5" t="inlineStr"><is><t>Capital budget utilization >= 90%</t></is></c>
              <c r="F5" t="inlineStr"><is><t>ERP Budget Utilization Report</t></is></c>
              <c r="G5" t="inlineStr"><is><t>1. Track capital procurement</t></is></c>
              <c r="H5" t="inlineStr"><is><t>Monthly</t></is></c>
              <c r="I5"><v>1</v></c>
            </row>
        XML);
        $this->actingAs($editor);
        $supPlanId = $this->post('/api/planning/excel-import', [
            'workbook' => $supFile, 'sheet' => 'Wijethunga', 'year' => 2026,
            'department_id' => $dept, 'owner_id' => $supervisor->id, 'save' => '1',
        ], ['Accept' => 'application/json'])->assertCreated()->json('id');

        $this->getJson('/api/planning/plans/'.$supPlanId)->assertOk()
            ->assertJsonPath('plan.kpas.0.kpis.0.source_document', 'ERP Budget Utilization Report');

        // 3. Sinhala B/C-grade format (whole number weights 60 + 40 = 100)
        $sinhalaFile = $this->buildWorkbook('Sinhala', <<<'XML'
            <row r="3"><c r="A3" t="inlineStr"><is><t>2026 කාර්ය සාධන සැලැස්ම</t></is></c></row>
            <row r="5">
              <c r="A5" t="inlineStr"><is><t>තුලිත ලකුණු පුවරුව</t></is></c>
              <c r="B5" t="inlineStr"><is><t>ප්‍රධාන කාර්ය සාධන ක්ෂේත්‍ර</t></is></c>
              <c r="C5" t="inlineStr"><is><t>කාර්ය සාධන දර්ශක</t></is></c>
              <c r="D5" t="inlineStr"><is><t>මූලාශ්‍ර ලේඛන</t></is></c>
              <c r="E5" t="inlineStr"><is><t>භාර පංගුව</t></is></c>
            </row>
            <row r="6">
              <c r="A6" t="inlineStr"><is><t>මූල්‍ය</t></is></c>
              <c r="B6" t="inlineStr"><is><t>වියදම් පාලනය</t></is></c>
              <c r="C6" t="inlineStr"><is><t>නඩත්තු වියදම් අවම කිරීම</t></is></c>
              <c r="D6" t="inlineStr"><is><t>මාසික වියදම් වාර්තාව</t></is></c>
              <c r="E6"><v>60</v></c>
            </row>
            <row r="7">
              <c r="A7" t="inlineStr"><is><t>අභ්‍යන්තර ක්‍රියාවලි</t></is></c>
              <c r="B7" t="inlineStr"><is><t>උපකරණ නඩත්තුව</t></is></c>
              <c r="C7" t="inlineStr"><is><t>සියලු උපකරණ ක්‍රියාත්මක තත්ත්වයේ තබා ගැනීම</t></is></c>
              <c r="D7" t="inlineStr"><is><t>නඩත්තු ලොග් පොත</t></is></c>
              <c r="E7"><v>40</v></c>
            </row>
        XML);
        $this->post('/api/planning/excel-import', [
            'workbook' => $sinhalaFile, 'sheet' => 'Sinhala', 'year' => 2026,
            'department_id' => $dept, 'owner_id' => $tech->id, 'save' => '1',
        ], ['Accept' => 'application/json'])->assertCreated();
    }

    public function test_four_level_kpi_alignment_rollup_fairness_permissions_and_root_cause_trace(): void
    {
        $dept = DB::table('departments')->insertGetId([
            'name' => 'Information Technology', 'code' => 'IT', 'color' => '#c5120c', 'is_active' => true,
        ]);
        $otherDept = DB::table('departments')->insertGetId([
            'name' => 'Procurement', 'code' => 'PROC', 'color' => '#0f766e', 'is_active' => true,
        ]);
        $editor = User::factory()->create(['system_role' => 'plan_editor', 'is_active' => true]);
        $this->grantPlanningDepartments($editor, [$dept]);
        $md = User::factory()->create(['system_role' => 'md', 'is_active' => true]);

        $hof = User::factory()->create(['name' => 'G A S Gajadeera', 'system_role' => 'member', 'is_active' => true, 'employee_number' => '14673']);
        $srMgr = User::factory()->create(['name' => 'W N A C Priyashantha', 'system_role' => 'member', 'is_active' => true, 'employee_number' => '16503']);
        $subMgr = User::factory()->create(['name' => 'A G L C Wijethunga', 'system_role' => 'member', 'is_active' => true, 'employee_number' => '11473']);
        $ruwan = User::factory()->create(['name' => 'Ruwan Senavirathna', 'system_role' => 'member', 'is_active' => true, 'employee_number' => '17013']);
        $geenothan = User::factory()->create(['name' => 'V M Geenothan', 'system_role' => 'member', 'is_active' => true, 'employee_number' => '17496']);
        $pratheep = User::factory()->create(['name' => 'G Pratheep', 'system_role' => 'member', 'is_active' => true, 'employee_number' => '17514']);

        DB::table('department_memberships')->insert([
            ['user_id' => $hof->id, 'department_id' => $dept, 'responsibility' => 'hof'],
            ['user_id' => $srMgr->id, 'department_id' => $dept, 'responsibility' => 'manager'],
            ['user_id' => $subMgr->id, 'department_id' => $dept, 'responsibility' => 'manager'],
            ['user_id' => $ruwan->id, 'department_id' => $dept, 'responsibility' => 'employee'],
            ['user_id' => $geenothan->id, 'department_id' => $dept, 'responsibility' => 'employee'],
            ['user_id' => $pratheep->id, 'department_id' => $dept, 'responsibility' => 'employee'],
        ]);
        DB::table('reporting_relationships')->insert([
            ['user_id' => $srMgr->id, 'manager_id' => $hof->id, 'department_id' => $dept],
            ['user_id' => $subMgr->id, 'manager_id' => $srMgr->id, 'department_id' => $dept],
            ['user_id' => $ruwan->id, 'manager_id' => $subMgr->id, 'department_id' => $dept],
            ['user_id' => $geenothan->id, 'manager_id' => $subMgr->id, 'department_id' => $dept],
            ['user_id' => $pratheep->id, 'manager_id' => $subMgr->id, 'department_id' => $dept],
        ]);

        // Publish 100% individual plans for all 6 people (auto-activating the 3 employees)
        $hofPlan = $this->createAndPublishSingleKpiPlan($editor, $hof->id, $dept, 'PLAN-HOF', 'Finance', 'HOF-KPI-1', 'Corporate IT Capital Budget', false);
        $srPlan = $this->createAndPublishSingleKpiPlan($editor, $srMgr->id, $dept, 'PLAN-SR', 'Finance', 'SR-KPI-1', 'Infrastructure Budget Delivery', false);
        $subPlan = $this->createAndPublishSingleKpiPlan($editor, $subMgr->id, $dept, 'PLAN-SUB', 'Finance', 'SUB-KPI-1', 'Ensure utilization of Capital Budget allocations', false);
        $ruwanPlan = $this->createAndPublishSingleKpiPlan($editor, $ruwan->id, $dept, 'PLAN-RUWAN', 'Finance', 'RUWAN-KPI-1', 'Optimize Network Cost Management', true);
        $geePlan = $this->createAndPublishSingleKpiPlan($editor, $geenothan->id, $dept, 'PLAN-GEE', 'Finance', 'GEE-KPI-1', 'Optimize UPS & Power Cost', true);
        $praPlan = $this->createAndPublishSingleKpiPlan($editor, $pratheep->id, $dept, 'PLAN-PRA', 'Finance', 'PRA-KPI-1', 'Optimize IT Hardware Cost', true);

        // Permission checks: Employee & MD cannot sync alignments
        $syncPayload = [
            'parent_plan_id' => $subPlan,
            'parent_kpi_code' => 'SUB-KPI-1',
            'parent_own_weight' => 0,
            'links' => [
                ['child_plan_id' => $ruwanPlan, 'child_kpi_code' => 'RUWAN-KPI-1', 'weight' => 0.4],
                ['child_plan_id' => $geePlan, 'child_kpi_code' => 'GEE-KPI-1', 'weight' => 0.3],
                ['child_plan_id' => $praPlan, 'child_kpi_code' => 'PRA-KPI-1', 'weight' => 0.3],
            ],
        ];
        $this->actingAs($ruwan)->postJson('/api/kpi-alignments/sync', $syncPayload)->assertForbidden();
        $this->actingAs($md)->postJson('/api/kpi-alignments/sync', $syncPayload)->assertForbidden();

        // Validation check: weights not summing to 100% rejected
        $this->actingAs($subMgr)->postJson('/api/kpi-alignments/sync', [
            ...$syncPayload,
            'links' => [
                ['child_plan_id' => $ruwanPlan, 'child_kpi_code' => 'RUWAN-KPI-1', 'weight' => 0.5],
                ['child_plan_id' => $geePlan, 'child_kpi_code' => 'GEE-KPI-1', 'weight' => 0.3],
            ],
        ])->assertUnprocessable();

        // Validation check: non-subordinate upward link rejected
        $this->actingAs($subMgr)->postJson('/api/kpi-alignments/sync', [
            'parent_plan_id' => $subPlan,
            'parent_kpi_code' => 'SUB-KPI-1',
            'links' => [
                ['child_plan_id' => $srPlan, 'child_kpi_code' => 'SR-KPI-1', 'weight' => 1.0],
            ],
        ])->assertUnprocessable();

        // Immediate Supervisor (Wijethunga) links Ruwan (40%) + Geenothan (30%) + Pratheep (30%)
        $this->actingAs($subMgr)->postJson('/api/kpi-alignments/sync', $syncPayload)->assertOk()
            ->assertJsonPath('linked_count', 3);

        // Sr-Mgr links to Wijethunga (100%), HOF links to Sr-Mgr (100%)
        $this->actingAs($srMgr)->postJson('/api/kpi-alignments/sync', [
            'parent_plan_id' => $srPlan, 'parent_kpi_code' => 'SR-KPI-1',
            'links' => [['child_plan_id' => $subPlan, 'child_kpi_code' => 'SUB-KPI-1', 'weight' => 1.0]],
        ])->assertOk();
        $this->actingAs($hof)->postJson('/api/kpi-alignments/sync', [
            'parent_plan_id' => $hofPlan, 'parent_kpi_code' => 'HOF-KPI-1',
            'links' => [['child_plan_id' => $srPlan, 'child_kpi_code' => 'SR-KPI-1', 'weight' => 1.0]],
        ])->assertOk();

        // Submit & review all 3 employees: Ruwan gets 80% (partial approval -20%), Geenothan 100%, Pratheep 100%
        $this->completeEmployeeTask($ruwan, $subMgr, 80, 'Network cost overrun penalty -20%');
        $this->completeEmployeeTask($geenothan, $subMgr, 100, 'Excellent UPS optimization');
        $this->completeEmployeeTask($pratheep, $subMgr, 100, 'Delivered on budget');

        // Verify individual fairness & exact multi-level rollup:
        // Ruwan = 80%, Geenothan = 100%, Pratheep = 100%, Wijethunga = 92%, Sr-Mgr = 92%, HOF = 92%
        $this->actingAs($ruwan)->getJson("/api/scorecard/{$ruwan->id}/2026")->assertOk()
            ->assertJsonPath('summary.overall_confirmed_pct', 80)
            ->assertJsonPath('rows.0.aligned_to.0.parent_kpi_code', 'SUB-KPI-1');

        $this->actingAs($geenothan)->getJson("/api/scorecard/{$geenothan->id}/2026")->assertOk()
            ->assertJsonPath('summary.overall_confirmed_pct', 100);

        $this->actingAs($subMgr)->getJson("/api/scorecard/{$subMgr->id}/2026")->assertOk()
            ->assertJsonPath('summary.overall_confirmed_pct', 92)
            ->assertJsonPath('rows.0.aligned_children_count', 3);

        $this->actingAs($hof)->getJson("/api/scorecard/{$hof->id}/2026")->assertOk()
            ->assertJsonPath('summary.overall_confirmed_pct', 92);

        // Department Bulk Summary reflects exact aligned scores
        $deptSummary = $this->actingAs($hof)->getJson("/api/reports/department/{$dept}/2026")->assertOk()->json('people');
        $byEpf = collect($deptSummary)->keyBy('employee_number');
        $this->assertEquals(80.0, (float) $byEpf['17013']['confirmed_completion']);
        $this->assertEquals(100.0, (float) $byEpf['17496']['confirmed_completion']);
        $this->assertEquals(100.0, (float) $byEpf['17514']['confirmed_completion']);
        $this->assertEquals(92.0, (float) $byEpf['11473']['confirmed_completion']);
        $this->assertEquals(92.0, (float) $byEpf['16503']['confirmed_completion']);
        $this->assertEquals(92.0, (float) $byEpf['14673']['confirmed_completion']);

        // MD Workspace reflects exact 92% rolled-up score on HOF KPI
        $this->actingAs($md)->getJson('/api/md/workspace?year=2026')->assertOk()
            ->assertJsonPath('activities.0.plan_id', $hofPlan)
            ->assertJsonPath('activities.0.kpi_code', 'HOF-KPI-1')
            ->assertJsonPath('activities.0.approved', 92);

        // Root-Cause Trace from HOF drills down 4 levels and pinpoints Ruwan's partial score (80%) as the exact root cause!
        $trace = $this->actingAs($md)->getJson("/api/kpi-alignments/trace?plan_id={$hofPlan}&kpi_code=HOF-KPI-1")->assertOk()->json();
        $this->assertEquals(92.0, (float) $trace['tree']['confirmed_progress']);
        $this->assertNotEmpty($trace['root_causes']);
        $this->assertSame('17013', $trace['root_causes'][0]['person_epf']);
        $this->assertSame('partial_score', $trace['root_causes'][0]['code']);
        $this->assertEquals(8.0, (float) $trace['root_causes'][0]['impact_loss_pct']); // (100 - 80) * 0.40 = 8.0% loss

        // Add an external blocked incident on Ruwan's task and verify trace shows protected badge
        $ruwanTaskId = DB::table('delivery_tasks')->where('assignee_id', $ruwan->id)->value('id');
        DB::table('service_incidents')->insert([
            'year' => 2026,
            'reported_by' => $ruwan->id,
            'affected_department_id' => $dept,
            'responsible_department_id' => $otherDept,
            'blocked_task_id' => $ruwanTaskId,
            'title' => 'Procurement tender delay',
            'description' => 'Waiting on vendor PO approval',
            'severity' => 'high',
            'status' => 'open',
            'started_at' => now(),
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        $traceWithIncident = $this->actingAs($hof)->getJson("/api/kpi-alignments/trace?plan_id={$hofPlan}&kpi_code=HOF-KPI-1")->assertOk()->json();
        $codes = array_column($traceWithIncident['root_causes'], 'code');
        $this->assertContains('blocked_external', $codes);

        // Delete one alignment link and confirm sibling weights rebalance to exact 100%
        $ruwanLinkId = DB::table('kpi_alignments')->where('parent_plan_id', $subPlan)->where('child_plan_id', $ruwanPlan)->value('id');
        $this->actingAs($editor)->deleteJson("/api/kpi-alignments/{$ruwanLinkId}")->assertOk();
        $remainingWeights = DB::table('kpi_alignments')->where('parent_plan_id', $subPlan)->pluck('weight')->map(fn ($w) => (float) $w)->all();
        $this->assertCount(2, $remainingWeights);
        $this->assertEqualsWithDelta(1.0, array_sum($remainingWeights), 0.0005);
        // After unlinking Ruwan (80%), Wijethunga's KPI is now 100% (Geenothan 100% + Pratheep 100%)
        $this->actingAs($subMgr)->getJson("/api/scorecard/{$subMgr->id}/2026")->assertOk()
            ->assertJsonPath('summary.overall_confirmed_pct', 100);
    }

    private function createAndPublishSingleKpiPlan(
        User $editor,
        int $ownerId,
        int $deptId,
        string $planCode,
        string $category,
        string $kpiCode,
        string $kpiTitle,
        bool $autoActivate,
    ): int {
        $this->actingAs($editor);
        $planId = $this->postJson('/api/planning/plans', [
            'code' => $planCode,
            'title' => "2026 Plan {$planCode}",
            'owner_id' => $ownerId,
            'year' => 2026,
            'kpas' => [[
                'code' => $kpiCode.'-KPA',
                'title' => $kpiTitle,
                'department_id' => $deptId,
                'category' => $category,
                'weight' => 1.0,
                'kpis' => [[
                    'code' => $kpiCode,
                    'title' => $kpiTitle,
                    'weight' => 1.0,
                    'target_value' => 100,
                    'target_unit' => 'percent',
                    'frequency' => 'Monthly',
                    'direction' => 'higher',
                    'activities' => [[
                        'code' => $kpiCode.'-ACT1',
                        'title' => 'Deliver '.$kpiTitle,
                        'weight' => 1.0,
                    ]],
                ]],
            ]],
        ])->assertCreated()->json('id');

        $this->postJson("/api/planning/plans/{$planId}/publish", [
            'revision' => 1,
            'auto_activate' => $autoActivate,
        ])->assertOk();

        return (int) $planId;
    }

    private function completeEmployeeTask(User $employee, User $reviewer, float $approvedScore, string $note): void
    {
        $task = $this->actingAs($employee)->getJson('/api/delivery/workspace')->assertOk()->json('tasks.0');
        $this->postJson("/api/delivery/tasks/{$task['id']}/submit", [
            'version' => $task['version'],
            'evidence' => 'Completed work evidence uploaded',
        ])->assertOk();

        $submissionId = DB::table('task_submissions')->where('task_id', $task['id'])->orderByDesc('id')->value('id');
        $currentVersion = (int) DB::table('delivery_tasks')->where('id', $task['id'])->value('version');
        $this->actingAs($reviewer)->postJson("/api/delivery/submissions/{$submissionId}/review", [
            'version' => $currentVersion,
            'decision' => 'approved',
            'approved_score' => $approvedScore,
            'review_note' => $note,
        ])->assertOk();
    }

    public function test_supervisor_can_increase_or_update_subordinate_task_score_without_reason(): void
    {
        $this->seed();
        $hof = User::where('employee_number', 'EMP001')->firstOrFail();
        $manager = User::where('employee_number', 'EMP004')->firstOrFail();
        $employee = User::where('employee_number', 'EMP007')->firstOrFail();
        $editor = User::where('employee_number', 'EMP011')->firstOrFail();
        $this->grantPlanningDepartments($editor);
        $deptId = (int) DB::table('departments')->where('code', 'IT')->value('id');

        $this->createAndPublishSingleKpiPlan($editor, (int) $employee->id, $deptId, 'EMP-DIRECT-2026', 'Internal Processes', 'KPI-1', 'Network Audit', true);
        $task = $this->actingAs($employee)->getJson('/api/delivery/workspace')->assertOk()->json('tasks.0');
        $this->assertEquals(0.0, (float) $task['confirmed_progress']);

        // Supervisor increases marks from 0% -> 75% with NO reason provided
        $this->actingAs($manager)->postJson("/api/delivery/tasks/{$task['id']}/supervisor-score", [
            'score' => 75,
        ])->assertOk()->assertJsonPath('score', 75);

        $updated = $this->actingAs($employee)->getJson('/api/delivery/workspace')->assertOk();
        $this->assertEquals(75.0, (float) $updated->json('tasks.0.confirmed_progress'));
        $this->assertEquals(75.0, (float) $updated->json('personal_scores.2026.confirmed_completion'));

        // HOF can also raise it to 100% without reason
        $this->actingAs($hof)->postJson("/api/delivery/tasks/{$task['id']}/supervisor-score", [
            'score' => 100,
        ])->assertOk()->assertJsonPath('score', 100);
        $this->assertSame('approved', DB::table('delivery_tasks')->where('id', $task['id'])->value('status'));

        // Self-scoring is forbidden
        $this->actingAs($employee)->postJson("/api/delivery/tasks/{$task['id']}/supervisor-score", [
            'score' => 100,
        ])->assertForbidden();
    }

    private function buildWorkbook(string $sheetName, string $rowsXml): UploadedFile
    {
        $path = tempnam(sys_get_temp_dir(), 'kpi-multi-');
        $zip = new ZipArchive;
        $zip->open($path, ZipArchive::OVERWRITE);
        $zip->addFromString('xl/workbook.xml', '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="'.$sheetName.'" r:id="rId1"/></sheets></workbook>');
        $zip->addFromString('xl/_rels/workbook.xml.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>');
        $zip->addFromString('xl/styles.xml', '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cellXfs><xf numFmtId="0"/><xf numFmtId="9"/></cellXfs></styleSheet>');
        $zip->addFromString('xl/worksheets/sheet1.xml', '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'.$rowsXml.'</sheetData></worksheet>');
        $zip->close();

        try {
            return UploadedFile::fake()->createWithContent($sheetName.'.xlsx', file_get_contents($path));
        } finally {
            unlink($path);
        }
    }
}
